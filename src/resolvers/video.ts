import {
	Video,
	VideoCategory,
	VideoStatus
} from "../generated/prisma/client.js"
import { throwApiError, throwValidationError } from "../utils.js"
import { apiErrors, validationErrors } from "../errors.js"
import { deletePhotoFiles } from "../services/photoStorage.js"
import { deleteVideoFiles } from "../services/videoStorage.js"
import {
	admins,
	videoDescriptionMaxLength,
	videoDurationMax,
	videoTitleMaxLength
} from "../constants.js"
import { ResolverContext, QueryResult } from "../types.js"

interface VideoInput {
	title: string
	description?: string | null
	category: VideoCategory
	status: VideoStatus
	duration?: number | null
}

const videoCategories: string[] = Object.values(VideoCategory)

/** Validates and cleans the input, a video can only be published with a video file */
function validateVideoInput(input: VideoInput, hasFile: boolean) {
	const title = input.title?.trim() ?? ""
	const description = input.description?.trim() || null
	const duration = input.duration ?? null

	throwValidationError(
		title.length == 0 ? validationErrors.titleTooShort : null,
		title.length > videoTitleMaxLength ? validationErrors.titleTooLong : null,
		description != null && description.length > videoDescriptionMaxLength
			? validationErrors.descriptionTooLong
			: null,
		!videoCategories.includes(input.category)
			? validationErrors.categoryInvalid
			: null,
		duration != null &&
			(!Number.isInteger(duration) ||
				duration < 1 ||
				duration > videoDurationMax)
			? validationErrors.videoDurationInvalid
			: null,
		input.status == "PUBLISHED" && !hasFile
			? validationErrors.videoFileRequired
			: null
	)

	return {
		title,
		description,
		category: input.category,
		status: input.status,
		duration
	}
}

function isAdmin(context: ResolverContext) {
	return context.user != null && admins.includes(context.user.Id)
}

/** The published videos, the newest first, optionally only of one category */
export async function listVideos(
	parent: any,
	args: { category?: VideoCategory },
	context: ResolverContext
): Promise<QueryResult<Video[]>> {
	const data = await context.prisma.video.findMany({
		where: {
			status: "PUBLISHED",
			fileName: { not: null },
			...(args.category != null ? { category: args.category } : {})
		},
		orderBy: [{ publishedAt: "desc" }, { id: "desc" }]
	})

	return { caching: true, data }
}

/** A published video, the admins also get the drafts */
export async function retrieveVideo(
	parent: any,
	args: { uuid: string },
	context: ResolverContext
): Promise<QueryResult<Video | null>> {
	const video = await context.prisma.video.findUnique({
		where: { uuid: args.uuid }
	})
	const visible =
		video != null &&
		((video.status == "PUBLISHED" && video.fileName != null) ||
			isAdmin(context))

	return { caching: true, data: visible ? video : null }
}

/** All videos including the drafts, the latest first */
export async function listAllVideos(
	parent: any,
	args: {},
	context: ResolverContext
): Promise<Video[]> {
	return await context.prisma.video.findMany({
		orderBy: [{ createdAt: "desc" }, { id: "desc" }]
	})
}

/** Creates a video without a file, the file and the thumbnail are uploaded with the REST endpoints */
export async function createVideo(
	parent: any,
	args: { input: VideoInput },
	context: ResolverContext
): Promise<Video> {
	const data = validateVideoInput(args.input, false)

	return await context.prisma.video.create({
		data: {
			...data,
			publishedAt: data.status == "PUBLISHED" ? new Date() : null
		}
	})
}

export async function updateVideo(
	parent: any,
	args: { uuid: string; input: VideoInput },
	context: ResolverContext
): Promise<Video> {
	const video = await context.prisma.video.findUnique({
		where: { uuid: args.uuid }
	})
	if (video == null) throwApiError(apiErrors.videoDoesNotExist)

	const data = validateVideoInput(args.input, video.fileName != null)

	return await context.prisma.video.update({
		where: { id: video.id },
		data: {
			...data,
			// The date of the first publication stays, so that the order does not change
			publishedAt:
				video.publishedAt ??
				(data.status == "PUBLISHED" ? new Date() : null)
		}
	})
}

export async function deleteVideo(
	parent: any,
	args: { uuid: string },
	context: ResolverContext
): Promise<boolean> {
	const video = await context.prisma.video.findUnique({
		where: { uuid: args.uuid }
	})
	if (video == null) throwApiError(apiErrors.videoDoesNotExist)

	await context.prisma.video.delete({ where: { id: video.id } })

	if (video.fileName != null) await deleteVideoFiles([video.fileName])
	if (video.thumbnailFileName != null)
		await deletePhotoFiles([video.thumbnailFileName])

	return true
}
