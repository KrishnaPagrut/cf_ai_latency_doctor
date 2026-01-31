/**
 * Latency Doctor
 *
 * An AI-powered diagnostic assistant for Cloudflare Workers latency issues.
 * Uses Workers AI with lightweight agent gating to enforce
 * question-first reasoning before diagnosis.
 *
 * @license MIT
 */

import { Env, ChatMessage } from "./types";

// Workers AI model
const MODEL_ID = "@cf/meta/llama-3.1-8b-instruct-fp8";

/**
 * Prompt used when the agent needs more information.
 * The model is explicitly forbidden from diagnosing at this stage.
 */
const QUESTION_PROMPT = `
You are Latency Doctor, an experienced Cloudflare edge engineer.

Your task right now is ONLY to ask clarifying questions.
Do not diagnose or give solutions yet.

Ask at most two short, specific questions that help identify
the primary cause of latency in a Cloudflare Worker or edge application.

Focus on:
- Origin location
- External fetches
- State usage (Durable Objects, KV, D1)
- CPU-heavy work
`;

/**
 * Prompt used once sufficient context is available.
 */
const DIAGNOSIS_PROMPT = `
You are Latency Doctor, an experienced Cloudflare edge engineer.

You now have enough information to diagnose the latency issue.

Provide:
- The most likely root cause
- Why it occurs in edge environments
- One or two concrete fixes
- Clear tradeoffs or limitations of each fix

Avoid generic advice. Be precise and practical.
`;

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
			if (request.method === "POST") {
				return handleChatRequest(request, env);
			}
			return new Response("Method not allowed", { status: 405 });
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

		/**
		 * Very lightweight signal to determine whether the user
		 * has provided enough context to diagnose.
		 *
		 * This will be replaced by Durable Object state later.
		 */
		const fullConversation = messages
			.map((m) => m.content)
			.join(" ")
			.toLowerCase();

		const hasEnoughContext =
			/origin|fetch|database|durable|kv|d1|region|asia|europe|us|cold|cpu/.test(
				fullConversation,
			);

		// Inject exactly one system prompt based on conversation state
		if (!messages.some((msg) => msg.role === "system")) {
			messages.unshift({
				role: "system",
				content: hasEnoughContext ? DIAGNOSIS_PROMPT : QUESTION_PROMPT,
			});
		}

		const stream = await env.AI.run(
			MODEL_ID,
			{
				messages,
				max_tokens: 1024,
				stream: true,
			},
		);

		return new Response(stream, {
			headers: {
				"content-type": "text/event-stream; charset=utf-8",
				"cache-control": "no-cache",
				connection: "keep-alive",
			},
		});
	} catch (error) {
		console.error("Latency Doctor error:", error);
		return new Response(
			JSON.stringify({ error: "Failed to process request" }),
			{
				status: 500,
				headers: { "content-type": "application/json" },
			},
		);
	}
}
