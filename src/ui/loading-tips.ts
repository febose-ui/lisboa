export interface LoadingTip {
  readonly en: string;
  readonly pt: string;
}

/** Short, feature-only loading tips drawn from mechanics already in the game. */
export const LOADING_TIPS: readonly LoadingTip[] = Object.freeze([
  {
    en: "Tram 28E shares narrow streets. Leave room for the rails and crossings.",
    pt: "O elétrico 28E partilha ruas estreitas. Deixe espaço junto aos carris e às passadeiras.",
  },
  {
    en: "Photo mode freezes the city. Open it from the pause menu.",
    pt: "O modo fotografia congela a cidade. Abra-o no menu de pausa.",
  },
  {
    en: "Sprinting downhill is fast, but stairs and kerbs still matter.",
    pt: "Correr a descer é rápido, mas as escadas e os lancis continuam a contar.",
  },
  {
    en: "Choose a street on the map and the radar shows the way there.",
    pt: "Escolha uma rua no mapa e o radar mostra o caminho até lá.",
  },
  {
    en: "Rain makes the calçada slippery. Brake earlier.",
    pt: "A chuva torna a calçada escorregadia. Trave mais cedo.",
  },
]);
