import { describe, expect, it } from "vitest"
import { validatePhotoOrder } from "../src/routes/photos.js"

describe("validatePhotoOrder", () => {
	const photos = ["a", "b", "c"]

	it("accepts every photo in a new order", () => {
		expect(validatePhotoOrder(photos, ["c", "a", "b"])).toEqual(["c", "a", "b"])
	})

	it("rejects a missing photo", () => {
		expect(validatePhotoOrder(photos, ["a", "b"])).toBeNull()
	})

	it("rejects a photo twice", () => {
		expect(validatePhotoOrder(photos, ["a", "a", "b"])).toBeNull()
	})

	it("rejects a photo of another toy", () => {
		expect(validatePhotoOrder(photos, ["a", "b", "x"])).toBeNull()
	})

	it("rejects anything but a list of uuids", () => {
		expect(validatePhotoOrder(photos, "a,b,c")).toBeNull()
		expect(validatePhotoOrder(photos, [1, 2, 3])).toBeNull()
		expect(validatePhotoOrder(photos, undefined)).toBeNull()
	})
})
