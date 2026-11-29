import { describe, expect, it } from "vitest"
import { Readable } from "node:stream"
import type { Request } from "express"
import { checkedVideoStream, type UploadState } from "../src/endpoints/video.js"
import { apiErrors } from "../src/errors.js"
import { videoMaxBytes } from "../src/constants.js"

const mp4Head = Buffer.from([
	0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d
])
const webmHead = Buffer.from([
	0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f
])

/** Streams the chunks through the check like a request body */
async function run(chunks: Buffer[], extension: string) {
	const state: UploadState = { error: null }
	const output: Buffer[] = []

	try {
		for await (const chunk of checkedVideoStream(
			Readable.from(chunks) as unknown as Request,
			extension,
			state
		)) {
			output.push(chunk)
		}
	} catch {}

	return { state, data: Buffer.concat(output) }
}

describe("checkedVideoStream", () => {
	it("passes an MP4 through unchanged, even if the header is split", async () => {
		const body = [
			mp4Head.subarray(0, 5),
			mp4Head.subarray(5),
			Buffer.from("rest")
		]
		const { state, data } = await run(body, "mp4")

		expect(state.error).toBeNull()
		expect(data).toEqual(Buffer.concat(body))
	})

	it("accepts a WebM file", async () => {
		const { state } = await run([webmHead, Buffer.from("data")], "webm")
		expect(state.error).toBeNull()
	})

	it("rejects a file that does not match the content type", async () => {
		const { state } = await run([mp4Head], "webm")
		expect(state.error).toBe(apiErrors.videoInvalid)
	})

	it("rejects a file that is too short", async () => {
		const { state } = await run([Buffer.from("abc")], "mp4")
		expect(state.error).toBe(apiErrors.videoInvalid)
	})

	it("rejects a video that is larger than the limit", async () => {
		const { state } = await run(
			[
				mp4Head,
				Buffer.alloc(videoMaxBytes - mp4Head.length),
				Buffer.alloc(1)
			],
			"mp4"
		)
		expect(state.error).toBe(apiErrors.videoTooLarge)
	})
})
