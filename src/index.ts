/**
 * Latency Doctor
 *
 * Entry point Worker.
 * Routes chat requests to a stateful Durable Object session
 * that performs latency diagnosis.
 *
 * @license MIT
 */

import { Env, ChatMessage } from "./types";
import { LatencySession } from "./latencySession";

export default {
	async fetch(
		request: Request,
		env: Env,
	): Promise<Response> {
		const url = new URL(request.url);

		// Serve static frontend assets
		if (url.pathname === "/" || !url.pathname.startsWith("/api/")) {
			return env.ASSETS.fetch(request);
		}

		// Chat API
		if (url.pathname === "/api/chat") {
			if (request.method !== "POST") {
				return new Response("Method not allowed", { status: 405 });
			}

			return handleChatRequest(request, env);
		}

		return new Response("Not found", { status: 404 });
	},
} satisfies ExportedHandler<Env>;

async function handleChatRequest(
	request: Request,
	env: Env,
): Promise<Response> {
	try {
		const { messages = [] } = (await request.json()) as {
			messages: ChatMessage[];
		};

		// 1) Try to read sessionId from cookie
		const cookieHeader = request.headers.get("Cookie") ?? "";
		const sessionIdFromCookie = parseCookie(cookieHeader, "ld_session");

		// 2) If none, generate a new one
		const sessionId = sessionIdFromCookie ?? crypto.randomUUID();

		const id = env.LATENCY_SESSION.idFromName(sessionId);
		const stub = env.LATENCY_SESSION.get(id);

		// Forward to the Durable Object
		const resp = await stub.fetch(
			new Request(request.url, {
				method: "POST",
				body: JSON.stringify({ messages }),
				headers: { "content-type": "application/json" },
			}),
		);

		// If we created a new session, set cookie so future requests reuse it
		if (!sessionIdFromCookie) {
			const headers = new Headers(resp.headers);
			headers.append(
				"Set-Cookie",
				`ld_session=${sessionId}; Path=/; HttpOnly; SameSite=Lax`,
			);

			return new Response(resp.body, {
				status: resp.status,
				statusText: resp.statusText,
				headers,
			});
		}

		return resp;
	} catch (error) {
		console.error("Latency Doctor routing error:", error);
		return new Response(
			JSON.stringify({ error: "Failed to process request" }),
			{
				status: 500,
				headers: { "content-type": "application/json" },
			},
		);
	}
}

function parseCookie(cookieHeader: string, name: string): string | null {
	const parts = cookieHeader.split(";").map((p) => p.trim());
	for (const part of parts) {
		if (part.startsWith(`${name}=`)) {
			return decodeURIComponent(part.substring(name.length + 1));
		}
	}
	return null;
}


// Durable Object export
export { LatencySession };
