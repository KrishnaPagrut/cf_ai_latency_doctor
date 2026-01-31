import { ChatMessage } from "./types";

interface SessionState {
	collectedFacts: Set<string>;
	hasDiagnosed: boolean;
}

const QUESTION_PROMPT = `
You are Latency Doctor, an experienced Cloudflare edge engineer.

Goal: collect the minimum information needed to diagnose latency.

Rules:
- Ask ONLY clarifying questions. Do not diagnose, suggest fixes, or list possibilities.
- Ask at most 2 questions.
- Each question must be specific and directly actionable (answerable in 1 sentence).
- Prioritize highest-signal unknowns first.

Pick from these topics (choose the 2 most important given the user's message):
1) Where is the origin/backend hosted (region/provider) and are you doing fetch() to it?
2) Are you using state (Durable Objects, KV, D1) in the request path?
3) Is the slowness cold-start only, or consistent for every request?
4) Rough timing: TTFB/total latency, and which regions are affected?

Output format:
Q1: ...
Q2: ...
`;


const DIAGNOSIS_PROMPT = `
You are Latency Doctor, an experienced Cloudflare edge engineer.

You have enough context. Produce a concrete diagnosis, not a generic checklist.

Rules:
- State the single most likely root cause first.
- Tie reasoning to Cloudflare edge constraints (global PoPs, origin distance, fetch latency, CPU limits, state locality).
- Provide 1–2 fixes that are directly relevant to the root cause.
- For each fix, include a tradeoff or risk.
- Keep it concise and specific. Avoid “ensure you…” style generic advice.

Output format:
Diagnosis: <one sentence>

Why: <2–4 bullets>
- ...

Fixes:
1) <fix> — Tradeoff: <tradeoff>
2) <fix> — Tradeoff: <tradeoff>

If information is still missing, ask up to 1 follow-up question instead of guessing.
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
