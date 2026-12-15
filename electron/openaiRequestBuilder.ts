// openaiRequestBuilder.ts
// Shared OpenAI-compatible client options, request builders, response parsers,
// and error formatters used by both OpenAI and DeepSeek providers.

import type { ClientOptions } from "openai";
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import {
  APIProvider,
  getProviderConfig,
  isOpenAICompatibleProvider,
  sanitizeModelForStage
} from "./providers";

export interface ProblemInfo {
  problem_statement: string;
  constraints?: string;
  example_input?: string;
  example_output?: string;
}

export interface FormattedSolution {
  code: string;
  thoughts: string[];
  time_complexity: string;
  space_complexity: string;
}

export interface SinglePassResult {
  problemInfo: ProblemInfo;
  solution: FormattedSolution;
}

export function detectImageMimeType(base64Data: string): "image/jpeg" | "image/png" {
  const trimmed = base64Data.trim();
  if (trimmed.startsWith("data:image/jpeg;base64,") || trimmed.startsWith("/9j/")) {
    return "image/jpeg";
  }
  return "image/png";
}

export function toImageDataUrl(base64Data: string): string {
  const trimmed = base64Data.trim();
  if (trimmed.startsWith("data:image/")) {
    return trimmed;
  }
  return `data:${detectImageMimeType(trimmed)};base64,${trimmed}`;
}

export function canUseSinglePassSolve(
  provider: APIProvider,
  extractionModel?: string,
  solutionModel?: string
): boolean {
  if (!isOpenAICompatibleProvider(provider)) {
    return false;
  }
  const effectiveExtraction = sanitizeModelForStage(
    extractionModel,
    provider,
    "extraction"
  );
  const effectiveSolution = sanitizeModelForStage(
    solutionModel,
    provider,
    "solution"
  );
  return effectiveExtraction === effectiveSolution;
}

export function createOpenAIClientOptions(
  provider: APIProvider,
  apiKey: string,
  overrides: Partial<ClientOptions> = {}
): ClientOptions {
  if (!isOpenAICompatibleProvider(provider)) {
    throw new Error(
      `Provider '${provider}' is not an OpenAI-compatible provider`
    );
  }

  const providerConfig = getProviderConfig(provider);
  const options: ClientOptions = {
    apiKey,
    // DeepSeek V4 Pro can think for close to a minute before it answers.
    timeout: provider === "deepseek" ? 120000 : 60000,
    maxRetries: 2,
    ...overrides
  };

  if (providerConfig.baseURL && !overrides.baseURL) {
    options.baseURL = providerConfig.baseURL;
  }

  return options;
}

type OutputLimits = Pick<ChatCompletionCreateParamsNonStreaming, "max_tokens" | "reasoning_effort">;

/**
 * DeepSeek models think before answering unless told otherwise, and the thinking counts
 * toward max_tokens: with the default effort a 4000-token cap can be spent before any
 * answer is written. Reading a screenshot needs no thinking; solving gets a little.
 */
export function outputLimits(provider: APIProvider, thinking: "none" | "low"): OutputLimits {
  if (provider !== "deepseek") return { max_tokens: 4000 };
  return {
    max_tokens: thinking === "none" ? 4000 : 16000,
    // The SDK's type predates "none", which DeepSeek accepts to turn thinking off.
    reasoning_effort: thinking as OutputLimits["reasoning_effort"]
  };
}

export function buildExtractionRequest(params: {
  provider: APIProvider;
  model?: string;
  language: string;
  imageDataList: string[];
  /** Replaces the coding-problem instruction, for other question types. */
  instruction?: string;
}): ChatCompletionCreateParamsNonStreaming {
  const model = sanitizeModelForStage(params.model, params.provider, "extraction");
  return {
    model,
    messages: [
      {
        role: "system",
        content:
          params.instruction ??
          "You are a coding challenge interpreter. Analyze the screenshot of the coding problem and extract all relevant information. Return the information in JSON format with these fields: problem_statement, constraints, example_input, example_output. Just return the structured JSON without any other text."
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: params.instruction
              ? "Extract the interview question from these screenshots. Return in JSON format."
              : `Extract the coding problem details from these screenshots. Return in JSON format. Preferred coding language we gonna use for this problem is ${params.language}.`
          },
          ...params.imageDataList.map((data) => ({
            type: "image_url" as const,
            image_url: { url: toImageDataUrl(data) }
          }))
        ]
      }
    ],
    response_format: { type: "json_object" },
    ...outputLimits(params.provider, "none"),
    temperature: 0.2
  };
}

export function buildSinglePassRequest(params: {
  provider: APIProvider;
  model?: string;
  language: string;
  imageDataList: string[];
}): ChatCompletionCreateParamsNonStreaming {
  const model = sanitizeModelForStage(params.model, params.provider, "extraction");
  return {
    model,
    messages: [
      {
        role: "system",
        content:
          "You are an expert coding interview assistant. Analyze the coding problem screenshots and return a single JSON object with keys: problem_statement (string), constraints (string), example_input (string), example_output (string), code (string containing only the optimal implementation in the requested language), thoughts (array of short insight strings), time_complexity (string with Big-O and 2-sentence explanation), space_complexity (string with Big-O and 2-sentence explanation). Return valid JSON only."
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: `Extract the coding problem from these screenshots and generate an optimal ${params.language} solution in the required JSON format.`
          },
          ...params.imageDataList.map((data) => ({
            type: "image_url" as const,
            image_url: { url: toImageDataUrl(data) }
          }))
        ]
      }
    ],
    response_format: { type: "json_object" },
    ...outputLimits(params.provider, "low"),
    temperature: 0.2
  };
}

export function parseSinglePassResponse(content: string): SinglePassResult | null {
  try {
    const trimmed = content.trim();
    const fenceMatch = trimmed.match(/^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i);
    const jsonText = fenceMatch ? fenceMatch[1].trim() : trimmed;
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const problemStatement =
      typeof parsed.problem_statement === "string"
        ? parsed.problem_statement.trim()
        : "";
    const code = typeof parsed.code === "string" ? parsed.code.trim() : "";

    if (!problemStatement || !code) {
      return null;
    }

    const thoughts = Array.isArray(parsed.thoughts)
      ? parsed.thoughts
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim())
      : [];

    return {
      problemInfo: {
        problem_statement: problemStatement,
        constraints:
          typeof parsed.constraints === "string" ? parsed.constraints : "",
        example_input:
          typeof parsed.example_input === "string" ? parsed.example_input : "",
        example_output:
          typeof parsed.example_output === "string" ? parsed.example_output : ""
      },
      solution: {
        code,
        thoughts:
          thoughts.length > 0
            ? thoughts
            : ["Optimal solution generated from the problem screenshots."],
        time_complexity:
          typeof parsed.time_complexity === "string" && parsed.time_complexity.trim()
            ? parsed.time_complexity.trim()
            : "Complexity not provided.",
        space_complexity:
          typeof parsed.space_complexity === "string" && parsed.space_complexity.trim()
            ? parsed.space_complexity.trim()
            : "Complexity not provided."
      }
    };
  } catch {
    return null;
  }
}

export function buildSolutionPrompt(
  problemInfo: ProblemInfo,
  language: string
): string {
  return `
Generate a detailed solution for the following coding problem:

PROBLEM STATEMENT:
${problemInfo.problem_statement}

CONSTRAINTS:
${problemInfo.constraints || "No specific constraints provided."}

EXAMPLE INPUT:
${problemInfo.example_input || "No example input provided."}

EXAMPLE OUTPUT:
${problemInfo.example_output || "No example output provided."}

LANGUAGE: ${language}

I need the response in the following format:
1. Code: A clean, optimized implementation in ${language}
2. Your Thoughts: A list of key insights and reasoning behind your approach
3. Time complexity: O(X) with a detailed explanation (at least 2 sentences)
4. Space complexity: O(X) with a detailed explanation (at least 2 sentences)

For complexity explanations, please be thorough. For example: "Time complexity: O(n) because we iterate through the array only once. This is optimal as we need to examine each element at least once to find the solution." or "Space complexity: O(n) because in the worst case, we store all elements in the hashmap. The additional space scales linearly with the input size."

Your solution should be efficient, well-commented, and handle edge cases.
`;
}

export function buildSolutionRequest(params: {
  provider: APIProvider;
  model?: string;
  problemInfo: ProblemInfo;
  language: string;
  /** Replaces the coding prompts, for other question types. */
  prompt?: { system: string; user: string };
}): ChatCompletionCreateParamsNonStreaming {
  const model = sanitizeModelForStage(params.model, params.provider, "solution");
  const promptText =
    params.prompt?.user ?? buildSolutionPrompt(params.problemInfo, params.language);

  return {
    model,
    messages: [
      {
        role: "system",
        content:
          params.prompt?.system ??
          "You are an expert coding interview assistant. Provide clear, optimal solutions with detailed explanations."
      },
      {
        role: "user",
        content: promptText
      }
    ],
    ...outputLimits(params.provider, "low"),
    temperature: 0.2
  };
}

export function buildDebugRequest(params: {
  provider: APIProvider;
  model?: string;
  problemInfo: ProblemInfo;
  language: string;
  imageDataList: string[];
}): ChatCompletionCreateParamsNonStreaming {
  const model = sanitizeModelForStage(params.model, params.provider, "debugging");
  return {
    model,
    messages: [
      {
        role: "system",
        content: `You are a coding interview assistant helping debug and improve solutions. Analyze these screenshots which include either error messages, incorrect outputs, or test cases, and provide detailed debugging help.

Your response MUST follow this exact structure with these section headers (use ### for headers):
### Issues Identified
- List each issue as a bullet point with clear explanation

### Specific Improvements and Corrections
- List specific code changes needed as bullet points

### Optimizations
- List any performance optimizations if applicable

### Explanation of Changes Needed
Here provide a clear explanation of why the changes are needed

### Key Points
- Summary bullet points of the most important takeaways

If you include code examples, use proper markdown code blocks with language specification (e.g. \`\`\`java).`
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: `I'm solving this coding problem: "${params.problemInfo.problem_statement}" in ${params.language}. I need help with debugging or improving my solution. Here are screenshots of my code, the errors or test cases. Please provide a detailed analysis with:
1. What issues you found in my code
2. Specific improvements and corrections
3. Any optimizations that would make the solution better
4. A clear explanation of the changes needed`
          },
          ...params.imageDataList.map((data) => ({
            type: "image_url" as const,
            image_url: { url: toImageDataUrl(data) }
          }))
        ]
      }
    ],
    ...outputLimits(params.provider, "low"),
    temperature: 0.2
  };
}

export function parseSolutionResponse(responseContent: string): FormattedSolution {
  const codeMatch = responseContent.match(/```(?:\w+)?\s*([\s\S]*?)```/);
  const code = codeMatch ? codeMatch[1].trim() : responseContent;
  const outsideCode = codeMatch ? responseContent.replace(codeMatch[0], "\n") : responseContent;
  const headingPattern =
    /^[ \t]*(?:#{1,6}[ \t]+)?(?:(?:\d+[.)]|[-*+])[ \t]+)?(\*{1,3}|_{1,3})?((?:Your[ \t]+)?Thoughts|Key Insights|Reasoning|Approach|(?:Time|Space)[ \t]+complexity|Complexity)(?::\1|\1:|\1(?=[ \t]*\r?$|[ \t]+(?:[-–—][ \t]*)?[*_`]*O\())/gim;
  const headings = [...outsideCode.matchAll(headingPattern)];
  const thoughtsHeading = /thoughts|key insights|reasoning|approach/i;
  const listMarker = /^(?:(?:[-*+]|\d+[.)])[ \t]+|•[ \t]*)/;
  const sectionText = (title: RegExp) => {
    const index = headings.findIndex(([, , heading]) => title.test(heading));
    if (index === -1) return "";
    const heading = headings[index];
    const inThoughts = thoughtsHeading.test(heading[2]);
    const nextHeading = headings.slice(index + 1).find(([marker, , nextTitle]) =>
      !(inThoughts && thoughtsHeading.test(nextTitle) && listMarker.test(marker.trimStart()))
    );
    return outsideCode.slice(heading.index + heading[0].length, nextHeading?.index).trim();
  };
  const thoughts = sectionText(thoughtsHeading)
    .split("\n")
    .map((line) => line.trim().replace(listMarker, ""))
    .filter(Boolean);

  let timeComplexity =
    "O(n) - Linear time complexity because we only iterate through the array once. Each element is processed exactly one time, and the hashmap lookups are O(1) operations.";
  let spaceComplexity =
    "O(n) - Linear space complexity because we store elements in the hashmap. In the worst case, we might need to store all elements before finding the solution pair.";

  const timeText = sectionText(/^time\b/i);
  if (timeText) {
    timeComplexity = timeText;
    if (!timeComplexity.match(/O\([^)]+\)/i)) {
      timeComplexity = `O(n) - ${timeComplexity}`;
    } else if (
      !timeComplexity.includes("-") &&
      !timeComplexity.includes("because")
    ) {
      const notationMatch = timeComplexity.match(/^O\([^)]+\)/i);
      if (notationMatch) {
        const notation = notationMatch[0];
        const rest = timeComplexity.replace(notation, "").trim();
        timeComplexity = `${notation} - ${rest}`;
      }
    }
  }

  const spaceText = sectionText(/^space\b/i);
  if (spaceText) {
    spaceComplexity = spaceText;
    if (!spaceComplexity.match(/O\([^)]+\)/i)) {
      spaceComplexity = `O(n) - ${spaceComplexity}`;
    } else if (
      !spaceComplexity.includes("-") &&
      !spaceComplexity.includes("because")
    ) {
      const notationMatch = spaceComplexity.match(/^O\([^)]+\)/i);
      if (notationMatch) {
        const notation = notationMatch[0];
        const rest = spaceComplexity.replace(notation, "").trim();
        spaceComplexity = `${notation} - ${rest}`;
      }
    }
  }

  return {
    code,
    thoughts:
      thoughts.length > 0
        ? thoughts
        : ["Solution approach based on efficiency and readability"],
    time_complexity: timeComplexity,
    space_complexity: spaceComplexity
  };
}

export function formatOpenAICompatibleError(
  error: unknown,
  provider: APIProvider
): string {
  const providerConfig = getProviderConfig(provider);
  const name = providerConfig.displayName;
  const errObj = error as {
    status?: number;
    response?: { status?: number };
    message?: string;
  };
  const status = errObj?.status ?? errObj?.response?.status;

  if (providerConfig.userDefinedEndpoint) {
    const code = (error as { code?: string; cause?: { code?: string } })?.cause?.code
      ?? (error as { code?: string })?.code;
    if (code === "ECONNREFUSED" || /connection error/i.test(errObj?.message ?? "")) {
      return "Could not reach the model server. Check that it is running and that the base URL in Settings is correct.";
    }
    if (status === 404) {
      return "The server did not find that model or endpoint. Check the model name and that the base URL ends in /v1.";
    }
  }

  if (status === 401) {
    return `Invalid ${name} API key. Please check your Settings or ${providerConfig.envVar} environment variable.`;
  }
  if (status === 402) {
    return `${name} account has insufficient balance. Please top up your ${name} account and try again.`;
  }
  if (status === 429) {
    return `${name} API rate limit exceeded or insufficient quota. Please try again later.`;
  }
  if (status && status >= 500) {
    return `${name} server error. Please try again later.`;
  }
  if (errObj?.message) {
    return errObj.message;
  }
  return `Failed to communicate with ${name} API. Please check your API key and try again.`;
}
