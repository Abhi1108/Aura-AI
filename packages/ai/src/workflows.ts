import type { AuraDatabase } from '@aura/db';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import {
  DEFAULT_GEMINI_FAST_MODEL,
  runMeteredAiPrompt,
  type AiProviderExecutor,
} from './gemini';

/** Input passed to the centralized LangGraph automation step workflow. */
export interface AutomationWorkflowInput {
  db: AuraDatabase;
  organizationId: number;
  automationId: number;
  automationRunId: number;
  stepIndex: number;
  step: Record<string, unknown>;
  context?: Record<string, unknown>;
  geminiApiKey?: string;
  callProvider?: AiProviderExecutor;
}

/** Structured outcome returned after running an automation step through LangGraph. */
export interface AutomationWorkflowResult {
  actionType: string;
  aiGeneratedText: string | null;
  tokensUsed: number;
  summary: string;
  metadata: Record<string, unknown>;
}

const WorkflowState = Annotation.Root({
  organizationId: Annotation<number>(),
  automationId: Annotation<number>(),
  automationRunId: Annotation<number>(),
  stepIndex: Annotation<number>(),
  step: Annotation<Record<string, unknown>>(),
  context: Annotation<Record<string, unknown>>(),
  actionType: Annotation<string>(),
  requiresAi: Annotation<boolean>(),
  aiPrompt: Annotation<string>(),
  aiGeneratedText: Annotation<string | null>(),
  tokensUsed: Annotation<number>(),
  summary: Annotation<string>(),
});

function readStepString(step: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = step[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return '';
}

/**
 * Executes one automation workflow step inside a deterministic LangGraph state machine,
 * replacing external n8n workflows with centralized TypeScript + Gemini orchestration.
 */
export async function executeAutomationStepGraph(
  input: AutomationWorkflowInput,
): Promise<AutomationWorkflowResult> {
  const graph = new StateGraph(WorkflowState)
    .addNode('classifyStep', async (state) => {
      const actionType =
        readStepString(state.step, 'type', 'action', 'channel', 'kind') || 'log';
      const promptTemplate = readStepString(state.step, 'prompt', 'aiPrompt', 'templatePrompt');
      const requiresAi =
        Boolean(promptTemplate) ||
        actionType === 'ai_reply' ||
        actionType === 'ai_draft' ||
        actionType === 'ai_summarize';

      const defaultPrompt =
        promptTemplate ||
        `Generate a concise clinic workflow message for action "${actionType}" (step #${
          state.stepIndex + 1
        }). Context: ${JSON.stringify(state.context ?? {})}`;

      return {
        actionType,
        requiresAi,
        aiPrompt: requiresAi ? defaultPrompt : '',
        aiGeneratedText: null,
        tokensUsed: 0,
      };
    })
    .addNode('runGeminiNode', async (state) => {
      const apiKey = input.geminiApiKey ?? process.env.GEMINI_API_KEY?.trim();
      const model =
        readStepString(state.step, 'model') || DEFAULT_GEMINI_FAST_MODEL;
      const systemPrompt =
        readStepString(state.step, 'systemPrompt') ||
        'You are Aura Clinic AI assistant generating structured workflow actions.';

      const result = await runMeteredAiPrompt(input.db, {
        organizationId: state.organizationId,
        channel: 'automation_workflow',
        provider: 'gemini',
        model,
        prompt: state.aiPrompt,
        systemPrompt,
        cacheTtlSeconds: 600,
        apiKey,
        metadata: {
          automationId: state.automationId,
          automationRunId: state.automationRunId,
          stepIndex: state.stepIndex,
          actionType: state.actionType,
        },
        callProvider: input.callProvider,
      });

      return {
        aiGeneratedText: result.text,
        tokensUsed: result.tokensUsed,
        summary: `LangGraph executed AI step "${state.actionType}" via Gemini (${model})`,
      };
    })
    .addNode('recordActionNode', async (state) => ({
      summary: `LangGraph recorded workflow step "${state.actionType}"`,
    }))
    .addEdge(START, 'classifyStep')
    .addConditionalEdges(
      'classifyStep',
      (state) => (state.requiresAi ? 'runGeminiNode' : 'recordActionNode'),
      {
        runGeminiNode: 'runGeminiNode',
        recordActionNode: 'recordActionNode',
      },
    )
    .addEdge('runGeminiNode', END)
    .addEdge('recordActionNode', END)
    .compile();

  const finalState = await graph.invoke({
    organizationId: input.organizationId,
    automationId: input.automationId,
    automationRunId: input.automationRunId,
    stepIndex: input.stepIndex,
    step: input.step,
    context: input.context ?? {},
    actionType: 'log',
    requiresAi: false,
    aiPrompt: '',
    aiGeneratedText: null,
    tokensUsed: 0,
    summary: '',
  });

  return {
    actionType: finalState.actionType,
    aiGeneratedText: finalState.aiGeneratedText,
    tokensUsed: finalState.tokensUsed,
    summary: finalState.summary,
    metadata: {
      engine: 'langgraph',
      provider: finalState.requiresAi ? 'gemini' : 'deterministic',
    },
  };
}
