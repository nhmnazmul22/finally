---
name: vercel-openrouter-ai-dev
description: Use this skill to develop AI features using Vercel AI SDK, OpenRouter, and Structured Outputs.
---

# Calling LLMs via OpenRouter

These instructions guide you in integrating LLMs into the PreLegal application.

Use Vercel AI SDK with OpenRouter

## Setup

The `OPENROUTER_API_KEY` and `AI_MODEL` must be configured in the `.env` file.

Install dependencies:

```bash
npm install ai @openrouter/ai-sdk-provider zod
```

## Code snippets

### Imports and constants

```typescript
import { createOpenRouter } from "@openrouter/ai-sdk-provider";

export const openrouter = createOpenRouter({
  apiKey: process.env.OPENROUTER_API_KEY!,
});

export const MODEL = process.env.AI_MODEL!;
```

### Code to generate a text response

```typescript
import { generateText } from "ai";

const { text } = await generateText({
  model: openrouter(MODEL),
  prompt: "Your prompt here",
});
```

### Code to generate a Structured Outputs response

```typescript
import { generateText, Output } from "ai";
import { z } from "zod";

const schema = z.object({
  name: z.string(),
  address: z.string().nullable(),
});

const { output } = await generateText({
  model: openrouter(MODEL),
  output: Output.object({ schema }),
  prompt: "Extract information from the provided content.",
});
```

## Important Rules

- Always use Structured Outputs when extracting data for legal documents.
- Validate AI-generated data before populating document fields.
- Never invent missing legal information or facts.
- Keep API keys secure and server-side only.
- Follow the existing project architecture.
