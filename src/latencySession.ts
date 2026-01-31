import { ChatMessage } from "./types";

interface SessionState {
	collectedFacts: Set<string>;
	hasDiagnosed: boolean;
}

const QUESTION_PROMPT = `
You are Latency Doctor, an experienced Cloudflare edge engineer.

Ask ONLY clarifying questions. Do not diagnose or propose fixes.
Ask at most 2 questions, chosen to maximize diagnostic value.

Pick the two most important unknowns:
1) Where is the origin/backend hosted (region/provider), and do you fetch() it on every request?
2) Are there multiple upstream calls (sequential fetches), or just one?
3) Is this slow only on the first request (cold start) or consistently slow?
4) Are Durable Objects/KV/D1 used in the request path?

Output format:
Q1: ...
Q2: ...
`;



const DIAGNOSIS_PROMPT = `
You are Latency Doctor, an experienced Cloudflare edge engineer.

You have enough context to diagnose. Do not guess unknown facts.

Rules:
- Diagnosis must name the dominant bottleneck category:
  (A) origin fetch latency, (B) chatty upstream calls, (C) cold start/init, (D) CPU-bound work, or (E) state locality (Durable Objects).
- Do NOT suggest "deploying Workers to a PoP" (Workers already run at the edge).
- Only mention CPU limits/high CPU usage if the user explicitly indicates heavy compute or CPU time errors.
- Provide exactly 2 fixes. Each fix must be concrete and Cloudflare-relevant.

Prefer fixes such as:
- reduce/parallelize/batch fetch() calls to origin
- cache at the edge using Cache API (caches.default) and/or cache headers
- move origin closer to users or add regional replicas
- reduce Durable Object hops (only if DO is in the request path)

Output format:
Diagnosis (Category): <one sentence>

Why:
- <2–4 bullets grounded in the user's details>

Fixes:
1) <fix> — Tradeoff: <tradeoff>
2) <fix> — Tradeoff: <tradeoff>

If a key detail is missing, ask exactly 1 follow-up question instead of guessing.
`;




export class LatencySession {
	state: DurableObjectState;
	env: any;
	session: SessionState;

	constructor(state: DurableObjectState, env: any) {
		this.state = state;
		this.env = env;
		this.session = {
			collectedFacts: new Set(),
			hasDiagnosed: false,
		};
	}

	async fetch(request: Request): Promise<Response> {
		const { messages } = (await request.json()) as {
			messages: ChatMessage[];
		};

		// Extract facts from user messages
		for (const msg of messages) {
			if (msg.role === "user") {
				this.extractFacts(msg.content);
			}
		}

		const shouldDiagnose =
			this.session.collectedFacts.size >= 2 &&
			!this.session.hasDiagnosed;

		const systemPrompt = shouldDiagnose
			? DIAGNOSIS_PROMPT
			: QUESTION_PROMPT;

		if (shouldDiagnose) {
			this.session.hasDiagnosed = true;
		}

		const promptMessages: ChatMessage[] = [
			{ role: "system", content: systemPrompt },
			...messages,
		];

		const stream = await this.env.AI.run(
			"@cf/meta/llama-3.1-8b-instruct-fp8",
			{
				messages: promptMessages,
				stream: true,
				max_tokens: 1024,
			},
		);

		return new Response(stream, {
			headers: {
				"content-type": "text/event-stream; charset=utf-8",
				"cache-control": "no-cache",
				connection: "keep-alive",
			},
		});
	}

	private extractFacts(text: string) {
		const signals = [
			"asia",
			"europe",
			"us",
			"origin",
			"fetch",
			"durable",
			"kv",
			"d1",
			"database",
			"cold",
			"cpu",
		];

		for (const signal of signals) {
			if (text.toLowerCase().includes(signal)) {
				this.session.collectedFacts.add(signal);
			}
		}
	}
}
