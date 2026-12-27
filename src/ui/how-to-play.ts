import { keyName, padName, type Control } from "../player/controls";
import type { GameLanguage } from "./game-settings";

type Topic =
  "move" | "drive" | "missions" | "map" | "doors" | "people" | "phone" | "police" | "photo";
type Copy = readonly [en: string, pt: string];

export const HOW_TO_PLAY: Readonly<
  Record<Topic, { readonly title: Copy; readonly keys: Copy; readonly touch: Copy }>
> = {
  move: {
    title: ["On foot", "A pé"],
    keys: [
      "{move} to walk, {look} to look around. {ShiftLeft} sprints and {Space} jumps.",
      "{move} para andar, {look} para olhar em volta. {ShiftLeft} corre e {Space} salta.",
    ],
    touch: [
      "Walk with the left stick and push it to the edge to sprint. Drag the street to look around.",
      "Ande com o manípulo esquerdo e empurre-o até à borda para correr. Arraste a rua para olhar em volta.",
    ],
  },
  drive: {
    title: ["Driving", "Conduzir"],
    keys: [
      "{KeyE} gets in and out of a nearby vehicle. {Space} brakes, {ShiftLeft} is the handbrake and {KeyB} puts a flipped car back on its wheels.",
      "{KeyE} entra e sai de um veículo próximo. {Space} trava, {ShiftLeft} é o travão de mão e {KeyB} endireita um carro capotado.",
    ],
    touch: [
      "Car gets in and Exit gets out. Push the stick up to accelerate and hold Brake to stop.",
      "Carro entra e Sair sai. Empurre o manípulo para cima para acelerar e mantenha Travar premido para parar.",
    ],
  },
  missions: {
    title: ["Missions", "Missões"],
    keys: [
      "Follow the yellow marker in the street and on the radar. Pick the next job in Missions or with {KeyJ} at a noticeboard.",
      "Siga o marcador amarelo na rua e no radar. Escolha o próximo trabalho em Missões ou com {KeyJ} junto a um quadro de anúncios.",
    ],
    touch: [
      "Follow the yellow marker in the street and on the radar. Pick the next job in Missions or tap the prompt at a noticeboard.",
      "Siga o marcador amarelo na rua e no radar. Escolha o próximo trabalho em Missões ou toque no aviso junto a um quadro de anúncios.",
    ],
  },
  map: {
    title: ["Map and travel", "Mapa e viagens"],
    keys: [
      "{KeyM} opens the map. Choose a street to set a route, then drive it or press {KeyT} to travel there.",
      "{KeyM} abre o mapa. Escolha uma rua para marcar a rota e depois conduza ou prima {KeyT} para viajar até lá.",
    ],
    touch: [
      "Tap Map, then a street to set a route. Drive it or tap Travel to go there.",
      "Toque em Mapa e depois numa rua para marcar a rota. Conduza ou toque em Viajar para ir até lá.",
    ],
  },
  doors: {
    title: ["Trams, ferries and doors", "Elétricos, barcos e portas"],
    keys: [
      "{KeyF} boards and leaves the 28E, the funiculars and the ferries, opens doors and collects azulejos.",
      "{KeyF} entra e sai do 28E, dos ascensores e dos barcos, abre portas e recolhe azulejos.",
    ],
    touch: [
      "Use boards the 28E, the funiculars and the ferries, opens doors and collects azulejos.",
      "Usar entra no 28E, nos ascensores e nos barcos, abre portas e recolhe azulejos.",
    ],
  },
  people: {
    title: ["Rui, Amélia and Inês", "Rui, Amélia e Inês"],
    keys: [
      "{Tab} switches between them. Hold it to choose. Story missions belong to Rui.",
      "{Tab} troca entre os três. Mantenha a tecla premida para escolher. As missões da história são do Rui.",
    ],
    touch: [
      "Tap Switch to change between them. Story missions belong to Rui.",
      "Toque em Trocar para mudar entre os três. As missões da história são do Rui.",
    ],
  },
  phone: {
    title: ["Phone", "Telemóvel"],
    keys: [
      "{KeyP} opens contacts, destinations and car delivery.",
      "{KeyP} abre os contactos, os destinos e a entrega de carros.",
    ],
    touch: [
      "Tap ••• and Phone for contacts, destinations and car delivery.",
      "Toque em ••• e em Telemóvel para contactos, destinos e entrega de carros.",
    ],
  },
  police: {
    title: ["Police", "Polícia"],
    keys: [
      "Stars above the radar mean the police want you. Stay out of their sight until the stars go out.",
      "As estrelas por cima do radar indicam que a polícia o procura. Mantenha-se fora da vista até se apagarem.",
    ],
    touch: [
      "Stars above the radar mean the police want you. Stay out of their sight until the stars go out.",
      "As estrelas por cima do radar indicam que a polícia o procura. Mantenha-se fora da vista até se apagarem.",
    ],
  },
  photo: {
    title: ["Photo mode", "Modo fotografia"],
    keys: [
      "{F2} hides or shows the interface. {KeyO} freezes the city. Fly the camera, change the light and save a PNG.",
      "{F2} oculta ou mostra a interface. {KeyO} congela a cidade. Mova a câmara, mude a luz e guarde um PNG.",
    ],
    touch: [
      "Choose Clean view in ••• to hide the interface. Tap the street to bring it back. Photo mode freezes the city so you can fly the camera, change the light and save a PNG.",
      "Escolha Sem interface em •••. Toque na rua para voltar a ver os controlos. O modo fotografia congela a cidade. Mova a câmara, mude a luz e guarde um PNG.",
    ],
  },
};

export interface InputDevice {
  readonly touch: boolean;
  readonly pad: boolean;
}

/** The name of a control on the device in the player's hands. */
export function controlLabel(control: Control, pt: boolean, pad: boolean) {
  const button = pad ? padName(control) : "—";
  return button === "—" ? keyName(control, pt) : button;
}

export function walkKeys(pt: boolean) {
  return (["KeyW", "KeyA", "KeyS", "KeyD"] as const).map((key) => keyName(key, pt)).join(" ");
}

function expand(token: string, pt: boolean, pad: boolean) {
  if (token === "move")
    return pad ? (pt ? "Analógico de movimento" : "Movement stick") : walkKeys(pt);
  if (token === "look")
    return pad ? (pt ? "analógico da câmara" : "camera stick") : pt ? "arraste" : "drag";
  return controlLabel(token as Control, pt, pad);
}

/** Every topic in the player's language, with the keys, buttons or touch
 * controls they are using now. Controls are drawn as key caps. */
export function fillHowToPlay(list: HTMLElement, language: GameLanguage, device: InputDevice) {
  const pt = language === "pt-PT";
  const index = pt ? 1 : 0;
  list.replaceChildren();
  for (const { title, keys, touch } of Object.values(HOW_TO_PLAY)) {
    const term = document.createElement("dt");
    term.textContent = title[index];
    const detail = document.createElement("dd");
    for (const part of (device.touch ? touch : keys)[index].split(/(\{\w+\})/)) {
      const token = /^\{(\w+)\}$/.exec(part)?.[1];
      if (!token || (token === "look" && !device.pad)) {
        detail.append(token ? expand(token, pt, false) : part);
        continue;
      }
      const cap = document.createElement("kbd");
      cap.textContent = expand(token, pt, device.pad);
      detail.append(cap);
    }
    list.append(term, detail);
  }
}
