# Latency Doctor (Cloudflare AI App)

Latency Doctor is a stateful AI assistant built on Cloudflare Workers AI that helps diagnose latency issues in Cloudflare Workers and edge applications. It runs as a chat app with streaming responses and uses a Durable Object session to ask targeted clarifying questions before producing a concrete diagnosis with two actionable fixes and tradeoffs.

## Deployed Demo
- Live app: (https://llm-chat-app.krishnapagrut.workers.dev/)

## Requirements Mapping (Cloudflare AI App)

### 1) LLM
- Uses Cloudflare Workers AI via `env.AI.run(...)`
- Model: `@cf/meta/llama-3.1-8b-instruct-fp8`

### 2) Workflow / Coordination
- Uses Durable Objects for session coordination and staged agent behavior:
  - Clarify (ask up to two high-signal questions)
  - Diagnose (produce a structured diagnosis + fixes)

### 3) User Input (Chat)
- Web chat UI (static assets) sends user messages to `POST /api/chat`
- Responses stream back using Server-Sent Events (SSE)

### 4) Memory / State
- Durable Object (`LatencySession`) stores per-session state:
  - collected context signals (origin/fetch/state/cold-start indicators)
  - whether a diagnosis has already been delivered
- This prevents the assistant from repeatedly re-diagnosing and enables follow-up questions that remain consistent within a session.

## What the agent does
1. User describes a latency symptom (e.g., “slow for users in Asia”)
3. Agent returns a structured diagnosis that names a dominant bottleneck category
4. Agent outputs exactly two concrete fixes with tradeoffs

## Architecture
- Frontend: static chat UI served from Worker assets (`public/`)
- Worker endpoint: `POST /api/chat`
- Durable Object: `LatencySession` (binding: `LATENCY_SESSION`)
- Workers AI: generates questions/diagnosis and streams output

High-level flow:
1. Browser → `POST /api/chat`
2. Worker routes request to the session DO instance (`LATENCY_SESSION`)
3. DO decides stage (clarify vs diagnose) using session state
4. DO calls Workers AI and streams the response back to the browser

## Running locally

### Prerequisites
- Node.js v18+
- Wrangler CLI
- Cloudflare account with Workers AI enabled

### Install
npm install

### Generate Worker type definitions
npm run cf-typegen

### Run Locally
npm run dev




