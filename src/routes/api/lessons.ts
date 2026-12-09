import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  GatewayError,
  PaymentRequiredError,
  PermissionDeniedError,
  RateLimitError,
  RequestRejectedError,
  downloadVideo,
  generateVideo,
  getVideo,
  streamResponse,
} from "@lovable.dev/ai-gateway";

const lessonSchema = z.object({
  title: z.string().min(3).max(120),
  summary: z.string().min(10).max(700),
  difficulty: z.enum(["Beginner", "Intermediate", "Advanced"]),
  duration: z.string().min(2).max(60),
  materials: z.array(z.string().min(1).max(160)).min(2).max(8),
  steps: z
    .array(
      z.object({
        title: z.string().min(2).max(100),
        instruction: z.string().min(10).max(700),
        tip: z.string().min(3).max(300),
      }),
    )
    .min(3)
    .max(6),
  quiz: z
    .array(
      z.object({
        question: z.string().min(5).max(240),
        options: z.array(z.string().min(1).max(180)).length(4),
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string().min(5).max(500),
      }),
    )
    .length(4),
  videoPrompt: z.string().min(20).max(3000),
});

const requestSchema = z.object({
  mode: z.enum(["plan", "video"]),
  topic: z.string().trim().max(300).optional(),
  artworkBase64: z.string().max(15_000_000).optional(),
  artworkMimeType: z
    .string()
    .regex(/^image\/[a-zA-Z0-9.+-]+$/)
    .optional(),
  critique: z.string().max(12_000).optional(),
  notes: z.string().max(4000).optional(),
  profilePrompt: z.string().max(6000).optional(),
  medium: z.string().max(80).optional(),
  videoPrompt: z.string().min(20).max(3000).optional(),
});

const jobSchema = z.object({
  id: z.string(),
  status: z.enum(["queued", "in_progress", "completed", "failed"]),
  progress: z.number().min(0).max(100),
  error: z.object({ code: z.string(), message: z.string() }).optional(),
});

const jsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string" },
    summary: { type: "string" },
    difficulty: { type: "string", enum: ["Beginner", "Intermediate", "Advanced"] },
    duration: { type: "string" },
    materials: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 8 },
    steps: {
      type: "array",
      minItems: 3,
      maxItems: 6,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string" },
          instruction: { type: "string" },
          tip: { type: "string" },
        },
        required: ["title", "instruction", "tip"],
      },
    },
    quiz: {
      type: "array",
      minItems: 4,
      maxItems: 4,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          question: { type: "string" },
          options: { type: "array", items: { type: "string" }, minItems: 4, maxItems: 4 },
          correctIndex: { type: "integer", minimum: 0, maximum: 3 },
          explanation: { type: "string" },
        },
        required: ["question", "options", "correctIndex", "explanation"],
      },
    },
    videoPrompt: { type: "string" },
  },
  required: [
    "title",
    "summary",
    "difficulty",
    "duration",
    "materials",
    "steps",
    "quiz",
    "videoPrompt",
  ],
} as const;

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function errorResponse(error: unknown) {
  if (error instanceof GatewayError) {
    console.error("[lessons] AI gateway error", {
      code: error.code,
      status: error.httpStatus,
      outcome: error.outcome,
      requestId: error.ids?.requestId,
      jobId: error.ids?.jobId,
    });

    if (error instanceof PaymentRequiredError) {
      return json({ error: "AI credits need to be topped up before creating this lesson." }, 402);
    }
    if (error instanceof RateLimitError) {
      return json(
        {
          error: "The AI studio is busy. Wait a moment, then try again without losing your lesson.",
        },
        429,
      );
    }
    if (error instanceof PermissionDeniedError) {
      return json(
        { error: "This AI lesson model is not currently available for the workspace." },
        403,
      );
    }
    if (error instanceof RequestRejectedError) {
      return json(
        { error: "The lesson request could not be used. Try a simpler art topic or image." },
        400,
      );
    }
    if (error.outcome === "unknown") {
      return json(
        { error: "The AI may still be working. Reopen this lesson before trying again." },
        502,
      );
    }
    return json(
      { error: "The AI could not complete that step. Your lesson and answers are still saved." },
      502,
    );
  }

  console.error("[lessons] unexpected error", error);
  return json({ error: "Something went wrong while creating the lesson. Please try again." }, 500);
}

async function createLessonPlan(body: z.infer<typeof requestSchema>) {
  const topic =
    body.topic?.trim() || "Create a hands-on lesson that helps me improve this artwork.";
  const context = [
    `LESSON GOAL: ${topic}`,
    body.medium && body.medium !== "none" ? `MEDIUM: ${body.medium.replace(/-/g, " ")}` : "",
    body.critique ? `CURRENT ART CRITIQUE:\n${body.critique}` : "",
    body.notes?.trim() ? `STUDENT NOTES:\n${body.notes.trim()}` : "",
    body.profilePrompt ? `LEARNING NEEDS: ${body.profilePrompt}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const content: Array<
    | { type: "input_text"; text: string }
    | { type: "input_image"; image_url: string; detail: "high" }
  > = [
    {
      type: "input_text",
      text: `${context}\n\nCreate a practical lesson with 3–6 hands-on steps, safe and affordable materials, and exactly four multiple-choice questions. Each question must have four plausible options, one correct answer, and a short explanation. Also write a videoPrompt for a single continuous eight-second close-up demonstration of the most important physical technique. The video prompt must describe visible hand movements, tools, camera angle and lighting, with no on-screen text, logos or narration.`,
    },
  ];

  if (body.artworkBase64) {
    content.push({
      type: "input_image",
      image_url: `data:${body.artworkMimeType || "image/png"};base64,${body.artworkBase64}`,
      detail: "high",
    });
  }

  const stream = await streamResponse({
    model: "openai/gpt-6-astra",
    instructions:
      "You are an encouraging master art teacher. Design safe, specific, achievable practice for the student's actual skill and medium. Teach through actions, not theory alone. Never ask students to copy or trace another artist's living work. Return a complete lesson using the required JSON schema.",
    input: [{ role: "user", content }],
    reasoning: { effort: "low" },
    max_output_tokens: 5000,
    text: {
      format: {
        type: "json_schema",
        name: "hands_on_art_lesson",
        schema: jsonSchema,
        strict: true,
      },
    },
  });

  let output = "";
  let refusal = "";
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") output += event.delta;
    if (event.type === "response.refusal.delta") refusal += event.delta;
  }

  if (refusal)
    return json({ error: "The AI could not create that lesson. Try a different art topic." }, 400);
  if (!output.trim())
    return json({ error: "The AI returned an empty lesson. Please try again." }, 502);

  try {
    return json({ lesson: lessonSchema.parse(JSON.parse(output)) });
  } catch (error) {
    console.error("[lessons] invalid structured lesson", error);
    return json({ error: "The lesson arrived in an unreadable format. Please try again." }, 502);
  }
}

async function createVideo(body: z.infer<typeof requestSchema>) {
  if (!body.videoPrompt)
    return json({ error: "The lesson is missing its video instructions." }, 400);

  const guidance =
    "Create a physically realistic, safe, hands-on art demonstration. Show only the artist's hands, tools and work surface in one continuous close-up shot. Use clear deliberate movements and soft studio lighting. Do not add captions, logos, faces, narration or branded characters.";
  const prompt = `${guidance}\n\n${body.videoPrompt}`;
  const input = body.artworkBase64
    ? [
        { type: "text" as const, text: prompt },
        {
          type: "image" as const,
          data: body.artworkBase64,
          mime_type: body.artworkMimeType || "image/png",
        },
      ]
    : prompt;

  const job = await generateVideo({
    model: "google/gemini-omni-1.2-flash",
    input,
    response_format: {
      type: "video",
      duration: "8s",
      resolution: "720p",
      aspect_ratio: "16:9",
    },
  });

  return json({ job });
}

async function handlePost({ request }: { request: Request }) {
  try {
    const parsed = requestSchema.safeParse(await request.json());
    if (!parsed.success)
      return json({ error: "Please provide a valid lesson topic or artwork." }, 400);
    const body = parsed.data;

    if (body.mode === "plan") {
      if (!body.topic?.trim() && !body.artworkBase64) {
        return json({ error: "Type an art topic or choose your current artwork first." }, 400);
      }
      return await createLessonPlan(body);
    }
    return await createVideo(body);
  } catch (error) {
    return errorResponse(error);
  }
}

async function handleGet({ request }: { request: Request }) {
  try {
    const url = new URL(request.url);
    const jobId = z
      .string()
      .regex(/^[a-zA-Z0-9._:-]{3,200}$/)
      .parse(url.searchParams.get("jobId"));
    const shouldDownload = url.searchParams.get("download") === "1";
    const job = jobSchema.parse(await getVideo(jobId));

    if (shouldDownload) {
      if (job.status !== "completed") return json({ error: "The video is not ready yet." }, 409);
      const video = await downloadVideo(jobId);
      return video.toResponse();
    }

    return json({ job });
  } catch (error) {
    if (error instanceof z.ZodError)
      return json({ error: "That video job could not be found." }, 400);
    return errorResponse(error);
  }
}

export const Route = createFileRoute("/api/lessons")({
  server: {
    handlers: {
      POST: handlePost,
      GET: handleGet,
    },
  },
});
