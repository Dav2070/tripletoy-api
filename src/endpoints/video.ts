import express, { Express, Request, Response } from "express"
import { randomUUID } from "node:crypto"
import { Readable } from "node:stream"
import { retrieveUserByAccessToken } from "../services/userService.js"
import { invalidateCache } from "../services/cachingService.js"
import {
	deletePhotoFiles,
	getPhotoUrl,
	storePhoto
} from "../services/photoStorage.js"
import {
	deleteVideoFiles,
	getVideoUrl,
	storeVideo,
	videoContentTypes,
	videosRoot
} from "../services/videoStorage.js"
import {
	detectImageExtension,
	photoContentTypes,
	sendError
} from "../routes/photos.js"
import { apiErrors } from "../errors.js"
import { admins, videoMaxBytes, videoThumbnailMaxBytes } from "../constants.js"
import type { ApiError } from "../types.js"
import type { AppDependencies } from "../appDependencies.js"

/** Set while the video is streamed if it is rejected, the storage may wrap the thrown error */
export interface UploadState {
	error: ApiError | null
}

function rejectUpload(state: UploadState, error: ApiError): never {
	state.error = error
	throw new Error(error.message)
}

// MP4 and MOV files start with a box like "ftyp" at byte 4, WebM files with the EBML header
const isoBoxTypes = ["ftyp", "moov", "wide", "mdat", "free", "skip"]

function matchesVideoType(head: Buffer, extension: string): boolean {
	if (extension == "webm") {
		return head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
	}

	return isoBoxTypes.includes(head.toString("ascii", 4, 8))
}

/**
 * Passes the request body through while checking the first bytes and the size, without
 * keeping more than the first chunks in memory
 */
export async function* checkedVideoStream(
	req: Request,
	extension: string,
	state: UploadState
) {
	let head = Buffer.alloc(0)
	let checked = false
	let size = 0

	for await (const chunk of req as AsyncIterable<Buffer>) {
		size += chunk.length
		if (size > videoMaxBytes) rejectUpload(state, apiErrors.videoTooLarge)

		if (checked) {
			yield chunk
			continue
		}

		head = Buffer.concat([head, chunk])
		if (head.length < 12) continue

		if (!matchesVideoType(head, extension))
			rejectUpload(state, apiErrors.videoInvalid)

		checked = true
		yield head
	}

	if (!checked) rejectUpload(state, apiErrors.videoInvalid)
}

/** Checks that the request comes from an admin, sends the error otherwise */
async function isAdminRequest(req: Request, res: Response): Promise<boolean> {
	let user
	try {
		user = await retrieveUserByAccessToken(req.headers.authorization)
	} catch (error) {
		sendError(
			res,
			error?.extensions?.code == apiErrors.davApiUnavailable.code
				? apiErrors.davApiUnavailable
				: apiErrors.sessionExpired
		)
		return false
	}

	if (user == null) {
		sendError(res, apiErrors.notAuthenticated)
		return false
	}

	if (!admins.includes(user.Id)) {
		sendError(res, apiErrors.actionNotAllowed)
		return false
	}

	return true
}

// Uploads the video file of a video and replaces the previous one. The body is the raw video,
// the Content-Type header the video type and the Authorization header the dav access token.
async function uploadVideoFile(
	req: Request<{ uuid: string }>,
	res: Response,
	{ prisma, redis }: AppDependencies
) {
	if (!(await isAdminRequest(req, res))) return

	const contentType = (req.headers["content-type"] ?? "").split(";")[0].trim()
	const extension = videoContentTypes[contentType]
	if (extension == null) return sendError(res, apiErrors.videoInvalid)

	// Too large videos are rejected right away if the size is known
	const contentLength = Number(req.headers["content-length"])
	if (contentLength > videoMaxBytes)
		return sendError(res, apiErrors.videoTooLarge)

	const video = await prisma.video.findUnique({
		where: { uuid: req.params.uuid }
	})
	if (video == null) return sendError(res, apiErrors.videoDoesNotExist)

	const fileName = `${randomUUID()}.${extension}`
	const state: UploadState = { error: null }

	try {
		await storeVideo(
			fileName,
			contentType,
			Readable.from(checkedVideoStream(req, extension, state))
		)
	} catch (error) {
		if (state.error != null) return sendError(res, state.error)
		throw error
	}

	let updatedVideo
	try {
		updatedVideo = await prisma.video.update({
			where: { id: video.id },
			data: { fileName }
		})
	} catch (error) {
		await deleteVideoFiles([fileName])
		throw error
	}

	if (video.fileName != null) await deleteVideoFiles([video.fileName])
	await invalidateCache(redis)

	res.status(200).json({
		uuid: updatedVideo.uuid,
		url: getVideoUrl(fileName)
	})
}

// Uploads the thumbnail of a video and replaces the previous one, the body is the raw image
async function uploadVideoThumbnail(
	req: Request<{ uuid: string }>,
	res: Response,
	{ prisma, redis }: AppDependencies
) {
	if (!(await isAdminRequest(req, res))) return

	const data: unknown = req.body
	if (!Buffer.isBuffer(data) || data.length == 0)
		return sendError(res, apiErrors.photoInvalid)

	const extension = detectImageExtension(data)
	if (extension == null) return sendError(res, apiErrors.photoInvalid)

	const video = await prisma.video.findUnique({
		where: { uuid: req.params.uuid }
	})
	if (video == null) return sendError(res, apiErrors.videoDoesNotExist)

	const fileName = `${randomUUID()}.${extension}`
	await storePhoto(fileName, data)

	let updatedVideo
	try {
		updatedVideo = await prisma.video.update({
			where: { id: video.id },
			data: { thumbnailFileName: fileName }
		})
	} catch (error) {
		await deletePhotoFiles([fileName])
		throw error
	}

	if (video.thumbnailFileName != null)
		await deletePhotoFiles([video.thumbnailFileName])
	await invalidateCache(redis)

	res.status(200).json({
		uuid: updatedVideo.uuid,
		thumbnailUrl: getPhotoUrl(fileName)
	})
}

function withErrorHandling(
	dependencies: AppDependencies,
	handler: (
		req: Request<{ uuid: string }>,
		res: Response,
		dependencies: AppDependencies
	) => Promise<void>
) {
	return async (req: Request<{ uuid: string }>, res: Response) => {
		try {
			await handler(req, res, dependencies)
		} catch (error) {
			console.error(error)
			if (!res.headersSent) sendError(res, apiErrors.unexpectedError)
		}
	}
}

export function setupVideoEndpoints(
	app: Express,
	dependencies: AppDependencies
) {
	// The locally stored videos (without DigitalOcean Spaces), with range requests for seeking
	app.use(
		"/video-files",
		express.static(videosRoot, {
			index: false,
			fallthrough: false,
			maxAge: "30d",
			immutable: true,
			setHeaders: res => {
				res.setHeader("X-Content-Type-Options", "nosniff")
			}
		})
	)

	// The video is streamed to the storage, so there is no body parser
	app.put(
		"/videos/:uuid/file",
		withErrorHandling(dependencies, uploadVideoFile)
	)

	app.put(
		"/videos/:uuid/thumbnail",
		express.raw({ type: photoContentTypes, limit: videoThumbnailMaxBytes }),
		withErrorHandling(dependencies, uploadVideoThumbnail)
	)

	// Too large thumbnails are rejected by express.raw before the handler above runs
	app.use(
		"/videos",
		(error: any, req: Request, res: Response, next: express.NextFunction) => {
			if (error?.type == "entity.too.large")
				return sendError(res, apiErrors.photoTooLarge)

			next(error)
		}
	)
}
