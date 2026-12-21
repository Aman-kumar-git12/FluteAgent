// Runs before every test file, before src/config/env.js is loaded. No real AI key is used:
// tests inject a fake provider or a fake API client.
process.env.NODE_ENV = 'test';
process.env.AGENT_SECRET = 'test-agent-secret-0123456789';
process.env.AI_PROVIDER = 'rules';
process.env.GEMINI_API_KEY = '';
process.env.OPENAI_API_KEY = '';
process.env.OPENAI_MODEL = 'gpt-test';
process.env.AI_CALL_TIMEOUT_MS = '1000';
process.env.MAX_INPUT_CHARS = '5000';
