/**
 * Escreve uma planilha .xlsx de uma aba, com toda célula em TEXTO.
 *
 * Texto de propósito: num CSV o Excel transforma o telefone em `5,51E+12`, come o
 * zero da frente do CPF e troca a data. Aqui o que está no cadastro é o que aparece.
 * E célula de texto nunca é executada como fórmula.
 */
import { strToU8, zipSync } from "fflate";

export const TIPO_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
/** O Excel recusa o arquivo inteiro se uma célula passar disto. */
const MAXIMO_POR_CELULA = 32_767;
const CABECA = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const PRINCIPAL = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELACOES = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACOTE = "http://schemas.openxmlformats.org/package/2006";

function escaparXml(texto: string): string {
  return (
    texto
      .slice(0, MAXIMO_POR_CELULA)
      // Caractere de controle é XML inválido: o Excel diria "arquivo corrompido".
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  );
}

/** 0 → A, 25 → Z, 26 → AA. */
function letraDaColuna(indice: number): string {
  let letra = "";
  for (let n = indice + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letra = String.fromCharCode(65 + ((n - 1) % 26)) + letra;
  }
  return letra;
}

function linhaXml(celulas: readonly string[], numero: number, estilo: number): string {
  const conteudo = celulas
    .map((valor, i) =>
      valor === ""
        ? ""
        : `<c r="${letraDaColuna(i)}${numero}" s="${estilo}" t="inlineStr"><is><t xml:space="preserve">${escaparXml(valor)}</t></is></c>`,
    )
    .join("");
  return `<row r="${numero}">${conteudo}</row>`;
}

export function escreverXlsx(
  aba: string,
  colunas: ReadonlyArray<{ titulo: string; largura: number }>,
  linhas: ReadonlyArray<readonly string[]>,
): Uint8Array<ArrayBuffer> {
  const larguras = colunas
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.largura}" customWidth="1"/>`)
    .join("");
  const planilha = [
    `${CABECA}<worksheet xmlns="${PRINCIPAL}">`,
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    `<cols>${larguras}</cols><sheetData>`,
    linhaXml(colunas.map((c) => c.titulo), 1, 1),
    ...linhas.map((linha, i) => linhaXml(linha, i + 2, 0)),
    "</sheetData></worksheet>",
  ].join("");

  return new Uint8Array(zipSync({
    "[Content_Types].xml": strToU8(
      `${CABECA}<Types xmlns="${PACOTE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TIPO_XLSX}.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `${CABECA}<Relationships xmlns="${PACOTE}/relationships"><Relationship Id="rId1" Type="${RELACOES}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    "xl/workbook.xml": strToU8(
      `${CABECA}<workbook xmlns="${PRINCIPAL}" xmlns:r="${RELACOES}"><sheets><sheet name="${escaparXml(aba)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `${CABECA}<Relationships xmlns="${PACOTE}/relationships"><Relationship Id="rId1" Type="${RELACOES}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELACOES}/styles" Target="styles.xml"/></Relationships>`,
    ),
    // Estilo 0 = texto (formato 49, "@"); estilo 1 = texto em negrito, o cabeçalho.
    "xl/styles.xml": strToU8(
      `${CABECA}<styleSheet xmlns="${PRINCIPAL}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(planilha),
  }));
}
