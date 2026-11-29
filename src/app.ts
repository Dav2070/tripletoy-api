import { ApolloServer } from "@apollo/server"
import { expressMiddleware } from "@as-integrations/express5"
import { ApolloServerPluginDrainHttpServer } from "@apollo/server/plugin/drainHttpServer"
import express from "express"
import http from "node:http"
import cors from "cors"
import { retrieveUserByAccessToken } from "./services/userService.js"
import { createPhotosRouter } from "./routes/photos.js"
import { setupDavWebhook } from "./endpoints/davWebhook.js"
import { setupVideoEndpoints } from "./endpoints/video.js"
import { invalidateCache } from "./services/cachingService.js"
import { createSchema } from "./schema.js"
import type { AppDependencies } from "./appDependencies.js"
import type { ResolverContext } from "./types.js"

// The chats are never cached, so these mutations don't need to invalidate the public cache
const cacheNeutralMutations = new Set(["sendChatMessage", "markChatAsRead"])

// Creates the application without opening connections or listening on a port.
// The caller owns the injected clients and must close them after server.stop().
export async function createApp(dependencies: AppDependencies) {
	BigInt.prototype["toJSON"] = function () {
		return this.toString()
	}

	const app = express()
	const httpServer = http.createServer(app)
	// Large videos take longer than the default of 5 minutes to upload on a slow connection.
	// The headers still have to arrive within headersTimeout.
	httpServer.requestTimeout = 60 * 60 * 1000
	const server = new ApolloServer<ResolverContext>({
		schema: createSchema(),
		plugins: [
			ApolloServerPluginDrainHttpServer({ httpServer }),
			{
				async requestDidStart() {
					return {
						async willSendResponse({ operation }) {
							if (
								operation?.operation === "mutation" &&
								!operation.selectionSet.selections.every(
									selection =>
										selection.kind === "Field" &&
										cacheNeutralMutations.has(selection.name.value)
								)
							)
								await invalidateCache(dependencies.redis)
						}
					}
				}
			}
		],
		introspection: true
	})
	await server.start()

	app.use(cors<cors.CorsRequest>(), createPhotosRouter(dependencies))
	setupDavWebhook(app, dependencies)
	setupVideoEndpoints(app, dependencies)

	app.use(
		"/",
		cors<cors.CorsRequest>(),
		express.json({ type: "application/json", limit: "50mb" }),
		expressMiddleware(server, {
			context: async ({ req }) => {
				const accessToken = req.headers.authorization
				const user = await retrieveUserByAccessToken(accessToken)

				return {
					prisma: dependencies.prisma,
					redis: dependencies.redis,
					accessToken,
					user
				}
			}
		})
	)

	return { app, server, httpServer }
}
