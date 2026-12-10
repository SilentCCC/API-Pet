const { randomUUID } = require('node:crypto');

const toolCalls = new Map();
const MAX_SAVED_TOOL_CALLS = 256;

function invalid(message) {
  throw new Error(`Gemini 请求格式：${message}`);
}

function rememberTool(call, part, scope) {
  const id = `call_${randomUUID()}`;
  const signature = part.thoughtSignature || call.thoughtSignature;
  const snakeSignature = part.thought_signature || call.thought_signature;
  const thought = signature ? { thoughtSignature: signature } : snakeSignature ? { thought_signature: snakeSignature } : null;
  if (call.id || thought) {
    toolCalls.set(id, { name: call.name, id: call.id, thought, scope });
    if (toolCalls.size > MAX_SAVED_TOOL_CALLS) toolCalls.delete(toolCalls.keys().next().value);
  }
  return id;
}

function messageParts(content) {
  if (typeof content === 'string') return content ? [{ text: content }] : [];
  if (content == null) return [];
  if (!Array.isArray(content)) invalid('消息内容必须是字符串或数组');
  return content.map(part => {
    if (part?.type === 'text') {
      if (typeof part.text !== 'string') invalid('文本内容必须是字符串');
      return { text: part.text };
    }
    if (part?.type === 'image_url') {
      const imageUrl = part.image_url?.url || '';
      const inline = /^data:(image\/(?:png|jpeg|webp|gif|heic|heif));base64,([\w+/=]+)$/i.exec(imageUrl);
      if (inline) return { inlineData: { mimeType: inline[1], data: inline[2] } };
      invalid('图片输入需要 Base64 Data URI');
    }
    invalid(`暂不支持消息内容 ${part?.type}`);
  });
}

function objectFrom(value) {
  let parsed = value ?? {};
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value || '{}'); }
    catch { invalid('函数参数必须是 JSON 对象'); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) invalid('函数参数必须是 JSON 对象');
  return parsed;
}

function functionResult(content) {
  if (Array.isArray(content)) {
    if (!content.every(part => part?.type === 'text')) invalid('函数结果只支持文本内容');
    content = content.map(part => part.text).join('\n');
  }
  if (typeof content === 'string') {
    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return { output: content ?? '' };
}

function geminiContents(messages, scope) {
  if (!Array.isArray(messages)) invalid('请求需要 messages 数组');
  const contents = [];
  const instructions = [];
  const callNames = new Map();
  for (const message of messages) {
    if (message.role === 'system' || message.role === 'developer') {
      if (typeof message.content !== 'string' && message.content?.some?.(part => part?.type !== 'text')) invalid('系统指令只支持文本');
      instructions.push(...messageParts(message.content));
      continue;
    }
    let role = 'user';
    let parts;
    if (message.role === 'tool') {
      const call = callNames.get(message.tool_call_id);
      if (!call) invalid('找不到函数结果对应的工具调用');
      parts = [{ functionResponse: { ...call, response: functionResult(message.content) } }];
    } else if (message.role === 'user' || message.role === 'assistant') {
      role = message.role === 'assistant' ? 'model' : 'user';
      parts = messageParts(message.content);
      if (message.role === 'assistant') {
        if (message.refusal) parts.push({ text: message.refusal });
        for (const tool of message.tool_calls || []) {
          if (tool.type !== 'function' || !tool.function?.name || !tool.id) invalid('函数调用缺少名称或 ID');
          const name = tool.function.name;
          const saved = toolCalls.get(tool.id);
          const previous = saved?.name === name && saved.scope === scope ? saved : {};
          const call = { name, ...(previous.id ? { id: previous.id } : {}) };
          callNames.set(tool.id, call);
          parts.push({ functionCall: { ...call, args: objectFrom(tool.function.arguments) }, ...previous.thought });
        }
      }
    } else invalid(`暂不支持消息角色 ${message.role}`);
    if (!parts.length) continue;
    const last = contents.at(-1);
    if (last?.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  }
  if (!contents.length) invalid('至少需要一条有内容的消息');
  return { contents, ...(instructions.length ? { systemInstruction: { parts: instructions } } : {}) };
}

function geminiRequest(body, { scope, googleSearch = false, includeThoughts = false } = {}) {
  const { model, stream, messages, tools, tool_choice: toolChoice } = body;
  const allowed = ['model', 'stream', 'messages', 'tools', 'tool_choice', 'max_tokens', 'max_completion_tokens', 'temperature',
    'top_p', 'stop', 'seed', 'presence_penalty', 'frequency_penalty', 'response_format', 'reasoning_effort', 'stream_options',
    'parallel_tool_calls', 'user', 'metadata', 'store', 'service_tier', 'safety_identifier', 'prompt_cache_key', 'prompt_cache_retention', 'n'];
  for (const [key, value] of Object.entries(body)) {
    if (value != null && !allowed.includes(key)) invalid(`暂不支持参数 ${key}`);
  }
  if (body.n != null && body.n !== 1) invalid('只支持一个候选回复');
  if (!model) invalid('缺少目标模型');
  const request = geminiContents(messages, scope);
  const generationConfig = {};
  for (const [key, target] of Object.entries({ temperature: 'temperature', top_p: 'topP', seed: 'seed',
    presence_penalty: 'presencePenalty', frequency_penalty: 'frequencyPenalty' })) {
    if (body[key] != null) generationConfig[target] = body[key];
  }
  const maxTokens = body.max_completion_tokens ?? body.max_tokens;
  if (maxTokens != null) generationConfig.maxOutputTokens = maxTokens;
  if (body.stop != null) generationConfig.stopSequences = Array.isArray(body.stop) ? body.stop : [body.stop];
  if (body.response_format && body.response_format.type !== 'text') {
    if (!['json_object', 'json_schema'].includes(body.response_format.type)) invalid('暂不支持此结构化输出格式');
    generationConfig.responseMimeType = 'application/json';
    if (body.response_format.type === 'json_schema') {
      if (!body.response_format.json_schema?.schema) invalid('结构化输出缺少 JSON Schema');
      generationConfig.responseJsonSchema = body.response_format.json_schema.schema;
    }
  }
  if (includeThoughts) generationConfig.thinkingConfig = { includeThoughts: true };
  if (body.reasoning_effort != null) {
    const level = String(body.reasoning_effort).toLowerCase();
    if (!['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(level)) invalid('暂不支持此思考级别');
    generationConfig.thinkingConfig = { ...generationConfig.thinkingConfig, thinkingLevel: ({ none: 'MINIMAL', xhigh: 'HIGH' })[level] || level.toUpperCase() };
  }
  if (Object.keys(generationConfig).length) request.generationConfig = generationConfig;
  if (tools?.length) {
    request.tools = [{ functionDeclarations: tools.map(tool => {
      if (tool.type !== 'function' || !tool.function?.name) invalid('只支持命名的函数工具');
      const { name, description, parameters } = tool.function;
      return { name, ...(description ? { description } : {}), ...(parameters ? { parametersJsonSchema: parameters } : {}) };
    }) }];
    if (toolChoice != null) {
      const modes = { none: 'NONE', auto: 'AUTO', required: 'ANY' };
      const selected = toolChoice?.type === 'function' ? toolChoice.function?.name : '';
      const mode = selected ? 'ANY' : modes[toolChoice];
      if (!mode) invalid('暂不支持此工具选择方式');
      request.toolConfig = { functionCallingConfig: { mode, ...(selected ? { allowedFunctionNames: [selected] } : {}) } };
    }
  }
  if (googleSearch) (request.tools ||= []).push({ googleSearch: {} });
  const modelPath = encodeURIComponent(String(model).replace(/^models\//, ''));
  const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  return { format: 'gemini', endpoint: `/v1beta/models/${modelPath}:${method}`, body: request };
}

const filteredReasons = ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT', 'MODEL_ARMOR'];

// Normalize every native event to an OpenAI chat chunk before encoding the client protocol.
class GeminiCompletion {
  constructor(model, scope) {
    this.id = `chatcmpl_${randomUUID()}`;
    this.model = model;
    this.scope = scope;
    this.created = Math.floor(Date.now() / 1000);
    this.toolIndex = 0;
  }

  chunk(payload) {
    if (payload.error) throw new Error(payload.error.message || '上游 Gemini 请求失败');
    if ((payload.candidates?.length || 0) > 1) throw new Error('上游 Gemini 返回了多个候选回复');
    const candidate = payload.candidates?.[0];
    const delta = {};
    for (const part of candidate?.content?.parts || []) {
      if (typeof part.text === 'string') {
        const key = part.thought ? 'reasoning_content' : 'content';
        delta[key] = (delta[key] || '') + part.text;
      }
      const call = part.functionCall || part.function_call;
      if (call) {
        if (!call.name || call.partialArgs || call.willContinue) throw new Error('上游 Gemini 返回了不完整的函数调用');
        (delta.tool_calls ||= []).push({ index: this.toolIndex++, id: rememberTool(call, part, this.scope), type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.args || {}) } });
      }
      if (part.inlineData || part.inline_data || part.fileData) throw new Error('Gemini 网关目前只支持文本和函数调用输出');
    }
    const finishReason = candidate?.finishReason;
    if (payload.promptFeedback?.blockReason || filteredReasons.includes(finishReason)) this.finishReason = 'content_filter';
    else if (finishReason === 'MAX_TOKENS') this.finishReason = 'length';
    else if (finishReason === 'STOP') this.finishReason = this.toolIndex ? 'tool_calls' : 'stop';
    else if (finishReason && finishReason !== 'FINISH_REASON_UNSPECIFIED') throw new Error(`上游 Gemini 结束原因：${finishReason}`);
    if (payload.usageMetadata) {
      const { promptTokenCount = 0, candidatesTokenCount = 0, thoughtsTokenCount = 0, cachedContentTokenCount = 0,
        totalTokenCount = promptTokenCount + candidatesTokenCount + thoughtsTokenCount } = payload.usageMetadata;
      this.usage = { prompt_tokens: promptTokenCount, completion_tokens: candidatesTokenCount + thoughtsTokenCount, total_tokens: totalTokenCount,
        prompt_tokens_details: { cached_tokens: cachedContentTokenCount }, completion_tokens_details: { reasoning_tokens: thoughtsTokenCount } };
    }
    const choices = Object.keys(delta).length || finishReason || payload.promptFeedback?.blockReason
      ? [{ index: 0, delta, finish_reason: this.finishReason || null }] : [];
    return { id: this.id, model: this.model, created: this.created, object: 'chat.completion.chunk', choices, ...(this.usage ? { usage: this.usage } : {}) };
  }

  finish() {
    if (!this.finishReason) throw new Error('上游 Gemini 响应未包含结束原因');
  }
}

function geminiToCompletion(payload, model, scope) {
  const completion = new GeminiCompletion(model, scope);
  const chunk = completion.chunk(payload);
  completion.finish();
  const choice = chunk.choices[0];
  const { tool_calls: calls, ...delta } = choice.delta;
  const message = { role: 'assistant', content: null, ...delta };
  if (calls) message.tool_calls = calls.map(({ id, type, function: fn }) => ({ id, type, function: fn }));
  return { ...chunk, object: 'chat.completion', choices: [{ index: 0, finish_reason: choice.finish_reason, message }] };
}

function geminiBaseUrls(bases) {
  return [...new Set(bases.map(base => base.replace(/(?:\/v1(?:beta)?)+$/i, '')))];
}

module.exports = { geminiRequest, geminiToCompletion, geminiBaseUrls, GeminiCompletion };
