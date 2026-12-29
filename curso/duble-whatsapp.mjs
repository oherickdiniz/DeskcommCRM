#!/usr/bin/env node
/**
 * Dublê do serviço de WhatsApp para a bancada das aulas: a janela "Conectar novo
 * WhatsApp" só mostra o código com o serviço respondendo. O código daqui não
 * conecta número nenhum (é um texto), então pode ir para uma foto pública.
 *
 *   node curso/duble-whatsapp.mjs   # porta 3999, a do WAHA_API_BASE_URL da bancada
 */
import http from "node:http";
import QRCode from "qrcode";

const sessoes = new Map();
const imagem = await QRCode.toBuffer("Código de exemplo das aulas. Não conecta nenhum número.", { width: 480, margin: 2 });

http
  .createServer(async (req, res) => {
    const json = (status, corpo) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(corpo));
    };
    const caminho = decodeURIComponent(new URL(req.url, "http://bancada").pathname);
    if (/^\/api\/[^/]+\/auth\/qr$/.test(caminho)) {
      res.writeHead(200, { "content-type": "image/png" });
      return res.end(imagem);
    }
    if (req.method === "POST" && caminho === "/api/sessions") {
      let corpo = "";
      for await (const pedaco of req) corpo += pedaco;
      const { name, config } = JSON.parse(corpo);
      sessoes.set(name, { name, status: "STOPPED", engine: "NOWEB", config, me: null });
      return json(201, sessoes.get(name));
    }
    const [, nome, operacao] = /^\/api\/sessions\/([^/]+)(?:\/(\w+))?$/.exec(caminho) ?? [];
    if (!nome) return json(404, { message: "fora do dublê" });
    // sessão que a semente já deu como conectada: o serviço confirma
    const sessao = sessoes.get(nome) ?? { name: nome, status: "WORKING", engine: "NOWEB", config: {}, me: null };
    if (operacao === "start") sessao.status = "SCAN_QR_CODE";
    return json(200, sessao);
  })
  .listen(3999, "127.0.0.1", () => console.info("dublê do WhatsApp em 127.0.0.1:3999"));
