export interface LoadingTip {
  readonly en: string;
  readonly pt: string;
}

/** Short, feature-only loading tips drawn from mechanics already in the game. */
export const LOADING_TIPS: readonly LoadingTip[] = Object.freeze([
  {
    en: "Tram 28E shares narrow streets. Leave room for the rails and crossings.",
    pt: "O eléctrico 28E partilha ruas estreitas. Deixa espaço para os carris e passadeiras.",
  },
  {
    en: "Photo mode freezes the city light; use it from the pause menu.",
    pt: "O modo fotográfico congela a luz da cidade; usa-o no menu de pausa.",
  },
  {
    en: "Sprinting downhill is fast, but stairs and kerbs still matter.",
    pt: "Correr a descer é rápido, mas as escadas e os lancis continuam a contar.",
  },
  {
    en: "The minimap route updates when you choose a destination on the city map.",
    pt: "A rota do minimapa actualiza quando escolhes um destino no mapa da cidade.",
  },
  {
    en: "Rain darkens the calçada and changes how headlights read at night.",
    pt: "A chuva escurece a calçada e muda a leitura dos faróis durante a noite.",
  },
]);
