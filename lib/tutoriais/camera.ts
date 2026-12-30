/** A "câmera" da aula: aproxima a foto do que a voz está mostrando. */
export type Caixa = { x: number; y: number; w: number; h: number };
export type Tamanho = { w: number; h: number };
export type Camera = { escala: number; x: number; y: number };

/** A caixa ocupa no máximo esta fração do palco: sobra contexto em volta. */
const OCUPACAO = 0.7;

/**
 * Onde pôr a foto dentro do palco. Sem foco, a tela inteira. Com foco, aproxima
 * até o tamanho real da tela: ampliar mais só borra a foto. Em tela cheia o palco
 * passa da largura da foto, e aí o limite cresce junto para a letra crescer também.
 */
export function enquadrar(palco: Tamanho, foto: Tamanho, foco?: Caixa | null): Camera {
  const inteira = Math.min(palco.w / foto.w, palco.h / foto.h);
  const limite = Math.max(1, palco.w / (foto.w * 0.9));
  const escala = foco
    ? Math.max(
        inteira,
        Math.min(limite, (palco.w * OCUPACAO) / foco.w, (palco.h * OCUPACAO) / foco.h),
      )
    : inteira;
  const eixo = (tamanho: number, daFoto: number, centro: number) => {
    const sobra = tamanho - daFoto * escala;
    // foto menor que o palco: centraliza; maior: segue o foco sem mostrar o vazio
    return sobra >= 0 ? sobra / 2 : Math.min(0, Math.max(sobra, tamanho / 2 - centro * escala));
  };
  return {
    escala,
    x: eixo(palco.w, foto.w, foco ? foco.x + foco.w / 2 : foto.w / 2),
    y: eixo(palco.h, foto.h, foco ? foco.y + foco.h / 2 : foto.h / 2),
  };
}

/** A caixa medida na foto, em pixels do palco. */
export function noPalco(camera: Camera, caixa: Caixa): Caixa {
  return {
    x: camera.x + caixa.x * camera.escala,
    y: camera.y + caixa.y * camera.escala,
    w: caixa.w * camera.escala,
    h: caixa.h * camera.escala,
  };
}
