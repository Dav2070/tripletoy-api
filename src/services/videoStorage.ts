import { DeleteObjectCommand } from "@aws-sdk/client-s3"
import { Upload } from "@aws-sdk/lib-storage"
import { createWriteStream } from "node:fs"
import { mkdir, unlink } from "node:fs/promises"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import {
	s3Client,
	spacesBucket,
	spacesRegion,
	uploadsRoot
} from "./photoStorage.js"

// All videos are stored under this prefix in the bucket
const spacesPrefix = "tripletoy/videos"
// Without DigitalOcean Spaces the videos are stored in this directory and served at /video-files
export const videosRoot = path.join(uploadsRoot, "videos")

export const videoContentTypes: Record<string, string> = {
	"video/mp4": "mp4",
	"video/quicktime": "mov",
	"video/webm": "webm"
}

// The file names come from the database, basename guards against path traversal anyway
function getKey(fileName: string) {
	return `${spacesPrefix}/${path.basename(fileName)}`
}

/** Url of the video for the clients, relative to the API if the video is stored locally */
export function getVideoUrl(fileName: string) {
	if (s3Client == null) return `/video-files/${path.basename(fileName)}`
	return `https://${spacesBucket}.${spacesRegion}.cdn.digitaloceanspaces.com/${getKey(fileName)}`
}

/**
 * Stores a video from a stream without keeping it in memory. Spaces gets it as multipart upload,
 * so the size does not have to be known. A partly written file is removed if the stream fails.
 */
export async function storeVideo(
	fileName: string,
	contentType: string,
	data: Readable
) {
	if (s3Client == null) {
		const filePath = path.join(videosRoot, path.basename(fileName))
		await mkdir(videosRoot, { recursive: true })

		try {
			await pipeline(data, createWriteStream(filePath))
		} catch (error) {
			await unlink(filePath).catch(() => {})
			throw error
		}

		return
	}

	// Aborted multipart uploads are cleaned up by lib-storage (leavePartsOnError is false)
	await new Upload({
		client: s3Client,
		params: {
			Bucket: spacesBucket,
			Key: getKey(fileName),
			Body: data,
			ACL: "public-read",
			ContentType: contentType,
			// The file names are random uuids, a file never changes
			CacheControl: "public, max-age=31536000, immutable"
		}
	}).done()
}

/** Removes stored video files, files that are already gone are ignored */
export async function deleteVideoFiles(fileNames: string[]) {
	for (const fileName of fileNames) {
		try {
			if (s3Client == null) {
				await unlink(path.join(videosRoot, path.basename(fileName)))
			} else {
				// Deleting an object that does not exist succeeds in S3
				await s3Client.send(
					new DeleteObjectCommand({
						Bucket: spacesBucket,
						Key: getKey(fileName)
					})
				)
			}
		} catch (error) {
			if (error?.code != "ENOENT") console.error(error)
		}
	}
}
