import { CheckoutSessionsController, TableObjectPriceType } from "dav-js"
import { throwApiError } from "../utils.js"
import { apiErrors } from "../errors.js"
import { drawingPrice, toyPhotoOrder } from "../constants.js"
import { getAbsolutePhotoUrl } from "../services/photoStorage.js"
import { ResolverContext } from "../types.js"
import { isToyOfNormalUser } from "../services/chatService.js"

/** Creates the dav (Stripe) checkout session for buying a toy */
export async function createToyCheckoutSession(
	parent: any,
	args: { uuid: string; successUrl: string; cancelUrl: string },
	context: ResolverContext
): Promise<{ url: string }> {
	const toy = await context.prisma.toy.findFirst({
		where: { uuid: args.uuid },
		include: { photos: { orderBy: toyPhotoOrder, take: 1 } }
	})

	if (toy == null) throwApiError(apiErrors.toyDoesNotExist)
	if (toy.soldAt != null) throwApiError(apiErrors.toyAlreadySold)
	if (toy.userId == BigInt(context.user.Id))
		throwApiError(apiErrors.cannotBuyOwnToy)

	// The checkout needs an image url, use the placeholder of the website if there is no photo
	const productImage =
		toy.photos.length > 0
			? getAbsolutePhotoUrl(toy.photos[0].fileName)
			: new URL("/assets/images/toy-placeholder.svg", args.successUrl).href

	const response =
		await CheckoutSessionsController.createPaymentCheckoutSession("url", {
			accessToken: context.accessToken,
			tableObjectUuid: toy.uuid,
			type: TableObjectPriceType.Order,
			price: toy.price,
			currency: "EUR",
			productName: toy.title,
			productImage,
			// The toys of normal users are handed over in person, the users arrange it in the chat
			collectShippingAddress: !isToyOfNormalUser(toy),
			successUrl: args.successUrl,
			cancelUrl: args.cancelUrl
		})

	const url = Array.isArray(response) ? null : response?.url

	if (!url) {
		console.error("Could not create the checkout session", response)
		throwApiError(apiErrors.unexpectedError)
	}

	return { url }
}

/** Creates the dav (Stripe) checkout session for paying a drawing that is turned into a toy */
export async function createDrawingCheckoutSession(
	parent: any,
	args: {
		uuid: string
		productName?: string
		successUrl: string
		cancelUrl: string
	},
	context: ResolverContext
): Promise<{ url: string }> {
	const drawing = await context.prisma.drawing.findFirst({
		where: { uuid: args.uuid }
	})

	// Other users must not learn that the drawing exists
	if (drawing == null || drawing.userId != BigInt(context.user.Id))
		throwApiError(apiErrors.drawingDoesNotExist)
	if (drawing.status != "PENDING_PAYMENT")
		throwApiError(apiErrors.drawingAlreadyPaid)

	const response =
		await CheckoutSessionsController.createPaymentCheckoutSession("url", {
			accessToken: context.accessToken,
			tableObjectUuid: drawing.uuid,
			type: TableObjectPriceType.Order,
			price: drawingPrice,
			currency: "EUR",
			productName: args.productName?.trim().slice(0, 100) || "Zeichnung zu Spielzeug",
			productImage: getAbsolutePhotoUrl(drawing.fileName),
			successUrl: args.successUrl,
			cancelUrl: args.cancelUrl
		})

	const url = Array.isArray(response) ? null : response?.url

	if (!url) {
		console.error("Could not create the checkout session", response)
		throwApiError(apiErrors.unexpectedError)
	}

	return { url }
}
