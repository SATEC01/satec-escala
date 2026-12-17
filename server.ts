import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '2mb' }));

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no painel Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

app.post('/api/analyze-logic', async (req, res) => {
  try {
    const { blueprint } = req.body ?? {};
    if (!blueprint || typeof blueprint !== 'object') {
      res.status(400).json({ error: 'Estrutura da planilha não fornecida.' });
      return;
    }

    const ai = getGeminiClient();
    const serialized = JSON.stringify(blueprint);

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      store: false,
      system_instruction:
        'Você é um especialista sênior em arquitetura de planilhas do Google Sheets. Analise o blueprint estrutural fornecido (abas, cabeçalhos, amostras, padrões de fórmulas, dependências cruzadas, intervalos nomeados, formatações condicionais e validações) e explique toda a lógica de funcionamento em português do Brasil de forma clara, objetiva e técnica. Baseie-se estritamente nos dados fornecidos no blueprint.',
      input: `Analise esta pasta de trabalho do Google Sheets e mapeie toda a sua lógica:\n\n${serialized}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            overview: {
              type: 'string',
              description:
                'Resumo claro do propósito geral da planilha e como seus componentes principais trabalham juntos.',
            },
            architectureRoleBySheet: {
              type: 'array',
              description: 'Papel lógico de cada aba na pasta de trabalho.',
              items: {
                type: 'object',
                properties: {
                  sheetName: { type: 'string' },
                  role: {
                    type: 'string',
                    description:
                      'Papel da aba (ex: Base de entradas, Tabela auxiliar, Motor de cálculo, Painel resumo).',
                  },
                  keyLogic: {
                    type: 'string',
                    description:
                      'Explicação objetiva do que as fórmulas e regras desta aba calculam.',
                  },
                },
                required: ['sheetName', 'role', 'keyLogic'],
              },
            },
            dataFlowSummary: {
              type: 'string',
              description:
                'Explicação de ponta a ponta de como os dados entram, são transformados pelas fórmulas/intervalos nomeados e chegam às saídas.',
            },
            keyFormulasAndRules: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Lista das principais fórmulas, intervalos nomeados e formatações condicionais explicados em linguagem natural.',
            },
            attentionPoints: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Riscos, erros encontrados, dependências frágeis, referências circulares ou pontos de atenção na manutenção.',
            },
          },
          required: [
            'overview',
            'architectureRoleBySheet',
            'dataFlowSummary',
            'keyFormulasAndRules',
            'attentionPoints',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({
        error: 'O modelo não retornou uma análise estruturada.',
      });
      return;
    }

    const parsed = JSON.parse(rawText);
    res.json({ analysis: parsed });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Falha ao analisar a planilha.';
    console.error('Error in /api/analyze-logic:', err);
    res.status(500).json({ error: message });
  }
});

app.post('/api/ask-logic', async (req, res) => {
  try {
    const { blueprint, question, history } = req.body ?? {};
    if (!blueprint || typeof question !== 'string' || !question.trim()) {
      res
        .status(400)
        .json({ error: 'Informe a estrutura da planilha e sua pergunta.' });
      return;
    }

    const ai = getGeminiClient();
    const serialized = JSON.stringify(blueprint);

    const historyText = Array.isArray(history)
      ? history
          .slice(-6)
          .map(
            (m: { role?: string; text?: string }) =>
              `${m.role === 'user' ? 'Usuário' : 'Analista'}: ${m.text || ''}`
          )
          .join('\n')
      : '';

    const promptParts = [
      `Blueprint estrutural da planilha:\n${serialized}`,
      historyText ? `\nHistórico recente:\n${historyText}` : '',
      `\nPergunta do usuário: ${question.trim()}`,
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      store: false,
      system_instruction:
        'Você é um especialista em auditoria e engenharia de planilhas do Google Sheets. Responda às perguntas do usuário em português do Brasil citando explicitamente os nomes reais das abas, coordenadas de células, fórmulas, intervalos nomeados e regras condicionais presentes no blueprint fornecido. Se algo não estiver presente no blueprint, diga claramente.',
      input: promptParts,
    });

    const answer = interaction.output_text?.trim();
    if (!answer) {
      res.status(502).json({ error: 'Não foi possível gerar uma resposta.' });
      return;
    }

    res.json({ answer });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Falha ao responder pergunta.';
    console.error('Error in /api/ask-logic:', err);
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
