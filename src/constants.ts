import type { Prisma } from "./generated/prisma/client.js"
export const toyTitleMaxLength = 100
export const toyDescriptionMaxLength = 5000
export const profileAgeMax = 120
export const profileDescriptionMaxLength = 1000
export const profileAddressFieldMaxLength = 100
// Digits, spaces and the usual separators, e.g. +49 170 1234567 or (030) 123-456
export const profilePhoneRegex = /^[0-9+()\/.\- ]{3,30}$/
// Stripe requires at least 0.50 €, dav allows at most 1000 € per order
export const toyPriceMin = 50
export const toyPriceMax = 100_000
// Sold toys stay visible in the public list for this long after the sale
export const soldToyVisibleDays = 7
// Coins for every completed order, the balance is calculated from the orders
export const coinsPerPurchase = 15
export const coinsPerSale = 10
// Coins for every paid drawing
export const coinsPerDrawing = 100
// Maximum number of toys on the map
export const toyLocationsMax = 500
export const toyPhotoMaxCount = 10
export const toyPhotoMaxBytes = 10 * 1024 * 1024
// The order of the photos of a toy, the id decides for photos uploaded before the position existed
export const toyPhotoOrder: Prisma.ToyPhotoOrderByWithRelationInput[] = [
	{ position: "asc" },
	{ id: "asc" }
]
// The dav user ids of the admins as comma-separated list, e.g. "12,34". The admins manage
// the events and decide which category a toy belongs to.
export const admins: number[] = (process.env.ADMIN_USER_IDS ?? "")
	.split(",")
	.map(id => Number(id.trim()))
	.filter(id => Number.isInteger(id) && id > 0)
// Events
export const eventTitleMaxLength = 100
export const eventDescriptionMaxLength = 2000
export const eventUrlMaxLength = 500
// Only the events within this radius in kilometers are shown by default
export const eventRadiusDefault = 50
export const eventRadiusMax = 500
// Maximum number of events in a list
export const eventsMax = 100
// Events without an end time are shown for this long after they started
export const eventDefaultDurationHours = 3
// Maximum number of drawings per user
export const drawingMaxCount = 20
// Price of turning a drawing into a toy in cents
export const drawingPrice = 4999
export const drawingMaxBytes = 10 * 1024 * 1024
// Videos on the playground
export const videoTitleMaxLength = 100
export const videoDescriptionMaxLength = 2000
// Up to 10 hours
export const videoDurationMax = 10 * 60 * 60
export const videoMaxBytes = 1024 * 1024 * 1024
export const videoThumbnailMaxBytes = 5 * 1024 * 1024
export const uploadsDir = process.env.UPLOADS_DIR || "uploads"

// The id of the Toy table of the app in the dav dashboard
export const toyTableId = Number(process.env.DAV_TOY_TABLE_ID)
// The table of the dav dashboard for the drawings, the table of the toys if not set
export const drawingTableId = Number(process.env.DAV_DRAWING_TABLE_ID) || toyTableId
// Public base url of this API, used for the product images in the checkout
export const publicUrl = (
	process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4002}`
).replace(/\/$/, "")
// Public url of the website, used for the links in the emails to the users
export const websiteUrl = (
	process.env.WEBSITE_URL || "http://localhost:3006"
).replace(/\/$/, "")
// Chats between normal users who bought toys from each other
export const chatMessageMaxLength = 2000
export const chatMessagesDefaultLimit = 50
export const chatMessagesMaxLimit = 100
