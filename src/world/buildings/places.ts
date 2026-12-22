import type { GeoPoint, Vec2 } from "../../contracts";

/**
 * Shops, cafés, banks and hotels from the map, so a street carries the names it
 * has in Lisbon. Only the name is taken: lettering and colours are ours, and no
 * logo is reproduced.
 */

/** Window displays, in the order `lisbon-shops.ts` paints them. */
export const TRADES = [
  "PASTELARIA",
  "LIVRARIA",
  "CAFÉ",
  "FLORES",
  "TABERNA",
  "PADARIA",
  "AZULEJOS",
  "MERCEARIA",
  "ÓPTICA",
  "FARMÁCIA",
  "GELADOS",
  "RESTAURANTE",
  "SAPATARIA",
  "ALFAIATE",
  "TABACARIA",
  "PAPELARIA",
  "MODA",
  "BANCO",
  "CABELEIREIRO",
  "TELEMÓVEIS",
  "SUPERMERCADO",
  "HOTEL",
  "DECORAÇÃO",
  "DESPORTO",
] as const;
export type Trade = (typeof TRADES)[number];

export interface ShopPlace {
  readonly id: string;
  readonly name: string;
  readonly at: Vec2;
  /** Index into `TRADES`. */
  readonly trade: number;
  /** Fascia and lettering colours, `0xrrggbb`. */
  readonly paint: number;
  readonly ink: number;
  /** Metres of street front it would like. */
  readonly front: number;
  /** Large enough to put its name on a hall of its own. */
  readonly anchor: boolean;
  readonly fuel: boolean;
}

const BY_SHOP: Readonly<Record<string, Trade>> = {
  bakery: "PADARIA",
  pastry: "PASTELARIA",
  confectionery: "PASTELARIA",
  chocolate: "PASTELARIA",
  coffee: "CAFÉ",
  tea: "CAFÉ",
  books: "LIVRARIA",
  stationery: "PAPELARIA",
  copyshop: "PAPELARIA",
  newsagent: "TABACARIA",
  tobacco: "TABACARIA",
  kiosk: "TABACARIA",
  "e-cigarette": "TABACARIA",
  lottery: "TABACARIA",
  florist: "FLORES",
  garden_centre: "FLORES",
  wine: "TABERNA",
  alcohol: "TABERNA",
  beverages: "TABERNA",
  tiles: "AZULEJOS",
  pottery: "AZULEJOS",
  gift: "AZULEJOS",
  art: "AZULEJOS",
  convenience: "MERCEARIA",
  greengrocer: "MERCEARIA",
  grocery: "MERCEARIA",
  deli: "MERCEARIA",
  butcher: "MERCEARIA",
  seafood: "MERCEARIA",
  health_food: "MERCEARIA",
  farm: "MERCEARIA",
  supermarket: "SUPERMERCADO",
  department_store: "SUPERMERCADO",
  mall: "SUPERMERCADO",
  wholesale: "SUPERMERCADO",
  optician: "ÓPTICA",
  hearing_aids: "ÓPTICA",
  chemist: "FARMÁCIA",
  medical_supply: "FARMÁCIA",
  cosmetics: "FARMÁCIA",
  perfumery: "FARMÁCIA",
  shoes: "SAPATARIA",
  leather: "SAPATARIA",
  bag: "SAPATARIA",
  tailor: "ALFAIATE",
  fabric: "ALFAIATE",
  dry_cleaning: "ALFAIATE",
  laundry: "ALFAIATE",
  clothes: "MODA",
  boutique: "MODA",
  fashion_accessories: "MODA",
  jewelry: "MODA",
  second_hand: "MODA",
  hairdresser: "CABELEIREIRO",
  beauty: "CABELEIREIRO",
  massage: "CABELEIREIRO",
  tattoo: "CABELEIREIRO",
  mobile_phone: "TELEMÓVEIS",
  electronics: "TELEMÓVEIS",
  computer: "TELEMÓVEIS",
  hifi: "TELEMÓVEIS",
  video_games: "TELEMÓVEIS",
  estate_agent: "BANCO",
  travel_agency: "BANCO",
  insurance: "BANCO",
  furniture: "DECORAÇÃO",
  interior_decoration: "DECORAÇÃO",
  houseware: "DECORAÇÃO",
  lighting: "DECORAÇÃO",
  kitchen: "DECORAÇÃO",
  doityourself: "DECORAÇÃO",
  hardware: "DECORAÇÃO",
  sports: "DESPORTO",
  bicycle: "DESPORTO",
  toys: "DESPORTO",
};
const BY_AMENITY: Readonly<Record<string, Trade>> = {
  cafe: "CAFÉ",
  restaurant: "RESTAURANTE",
  fast_food: "RESTAURANTE",
  bar: "TABERNA",
  pub: "TABERNA",
  nightclub: "TABERNA",
  ice_cream: "GELADOS",
  bank: "BANCO",
  bureau_de_change: "BANCO",
  post_office: "BANCO",
  pharmacy: "FARMÁCIA",
  cinema: "HOTEL",
  theatre: "HOTEL",
  fuel: "MERCEARIA",
};
const BY_TOURISM: Readonly<Record<string, Trade>> = {
  hotel: "HOTEL",
  hostel: "HOTEL",
  guest_house: "HOTEL",
  museum: "HOTEL",
  gallery: "HOTEL",
};

const NO_SHOPFRONT = /^(no|vacant|erotic|car_wash|storage_rental)$/;
const ANCHORS =
  /^(mall|supermarket|department_store|doityourself|furniture|car|wholesale|garden_centre|electronics|sports)$/;

const WHITE = 0xffffff;
const DARK = 0x1d1f21;

/** Plain fascia colours that make the city's chains easy to tell apart. */
const CHAINS: Readonly<Record<string, readonly [paint: number, ink: number]>> = {
  "my auchan": [0xd8232a, WHITE],
  auchan: [0xd8232a, WHITE],
  "millennium bcp": [0xc4155a, WHITE],
  "pingo doce": [0x2f7d3b, WHITE],
  "caixa geral de depósitos": [0x0d6db5, WHITE],
  ctt: [0xd3222b, WHITE],
  "banco ctt": [0xd3222b, WHITE],
  "continente bom dia": [0xcf2030, WHITE],
  continente: [0xcf2030, WHITE],
  "continente modelo": [0xcf2030, WHITE],
  santander: [0xd8121a, WHITE],
  "santander totta": [0xd8121a, WHITE],
  "novo banco": [0x1e8a5a, WHITE],
  galp: [0xe8641b, WHITE],
  "mcdonald's": [0x24452c, 0xf6c23a],
  "a padaria portuguesa": [0xf0e4cb, 0x6b2f28],
  wells: [0x2e9c94, WHITE],
  repsol: [0xf0f0ec, 0xc4501c],
  lidl: [0x1450a0, 0xf6dc3a],
  "burger king": [0x5a2618, 0xf4e6cf],
  "banco português de investimento": [0xe5702a, WHITE],
  bpi: [0xe5702a, WHITE],
  "banco montepio": [0x1b3f78, 0xf4c33a],
  montepio: [0x1b3f78, 0xf4c33a],
  bp: [0x137a3c, 0xf3e25a],
  celeiro: [0x5c8a35, WHITE],
  "5àsec": [0x1d4a92, WHITE],
  abanca: [0x4a8fd0, WHITE],
  "pizza hut": [0xb5202a, WHITE],
  parfois: [0xf1ece4, DARK],
  starbucks: [0x14593f, WHITE],
  aldi: [0x17305f, WHITE],
  bankinter: [0xec6a1e, WHITE],
  "100 montaditos": [0x8f2626, 0xf4e6cf],
  "ale-hop": [0xf0efe9, 0xc32530],
  amanhecer: [0xe08a22, WHITE],
  telepizza: [0xc4222b, WHITE],
  worten: [0xcc1f2d, WHITE],
  fnac: [0xd99a1c, DARK],
  multiópticas: [0x1a4f98, WHITE],
  humana: [0x2b2b2b, WHITE],
  kfc: [0xb3202b, WHITE],
  sephora: [0x161616, WHITE],
  "massimo dutti": [0x23262b, WHITE],
  vodafone: [0xd3151d, WHITE],
  normal: [0xe9e7e0, DARK],
  "domino's": [0x1a5f97, WHITE],
  bertrand: [0x24282d, WHITE],
  intimissimi: [0x2f2b2a, WHITE],
  mango: [0x17181a, WHITE],
  subway: [0x1c7a40, 0xf5cf3c],
  zara: [0x17181a, WHITE],
  meo: [0x178fc4, WHITE],
  "crédito agrícola": [0x1f7f45, WHITE],
  "united colors of benetton": [0x2f8a44, WHITE],
  "h&m": [0xf0efec, 0xc0202c],
  "levi's": [0xb0202c, WHITE],
  nos: [0x1b1c1f, WHITE],
  cepsa: [0xc9252c, WHITE],
  prio: [0x2a9b4a, WHITE],
  ikea: [0x1656a0, 0xf6d83a],
  "leroy merlin": [0x4c8f2c, WHITE],
  decathlon: [0x1b62a8, WHITE],
  mercadona: [0x1f8a4c, WHITE],
  minipreço: [0xc9252c, WHITE],
  "el corte inglés": [0x146b3a, WHITE],
};

/** Painted timber and enamel for everybody else. */
const HOUSE_STYLES: readonly (readonly [paint: number, ink: number])[] = [
  [0x204640, 0xf3e3ba],
  [0x6d2f28, 0xf3e3ba],
  [0x254058, 0xf1ead8],
  [0x4c5638, 0xf3e8c8],
  [0x26282b, 0xe9dfc8],
  [0xece3cf, 0x3a2a20],
  [0x7a5a34, 0xf6ecd4],
  [0x345a63, 0xf4efe0],
  [0xe5ddd0, 0x24404f],
  [0x5a2c3c, 0xf3e4d6],
];
const PHARMACY: readonly [number, number] = [0x1f7f4c, WHITE];

const LONGEST = 26;

/** What fits on a fascia: no branch, address or slogan after the name. */
export function signName(tags: GeoPoint["tags"]): string | undefined {
  const full = (tags.brand ?? tags.name)?.split(";")[0]!.trim();
  if (!full) return undefined;
  let name = full.split(/\s+[-–—|/:]\s+|\s*[(,|]/u)[0]!.trim() || full;
  if (name.length > LONGEST) {
    const cut = name.lastIndexOf(" ", LONGEST);
    name = name.slice(0, cut > 8 ? cut : LONGEST).replace(/\s+(de|da|do|dos|das|e|&|the)$/iu, "");
  }
  return name;
}

/** Whether a tagged level reaches the pavement; most places do not say. */
function atStreet(level: string | undefined): boolean {
  return level === undefined || level.split(/[;,]/u).some((floor) => parseFloat(floor) === 0);
}

function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index++)
    value = Math.imul(value ^ text.charCodeAt(index), 16777619);
  return (value ^ (value >>> 15)) >>> 0;
}

export function shopPlaces(props: readonly GeoPoint[] = []): ShopPlace[] {
  const places: ShopPlace[] = [];
  for (const { id, tags, position } of props) {
    const { shop, amenity = "", tourism = "" } = tags;
    if ((shop && NO_SHOPFRONT.test(shop)) || !atStreet(tags.level)) continue;
    const trade =
      (shop ? (BY_SHOP[shop] ?? "PAPELARIA") : undefined) ??
      BY_AMENITY[amenity] ??
      BY_TOURISM[tourism];
    const name = trade && signName(tags);
    if (!name) continue;
    const fuel = amenity === "fuel";
    const [paint, ink] =
      CHAINS[name.toLowerCase()] ??
      (amenity === "pharmacy" ? PHARMACY : HOUSE_STYLES[hash(name) % HOUSE_STYLES.length]!);
    const anchor = ANCHORS.test(shop ?? "");
    places.push({
      id,
      name,
      at: { x: position.x, z: position.z },
      trade: TRADES.indexOf(trade),
      paint,
      ink,
      front: anchor ? 14 : trade === "BANCO" || trade === "HOTEL" ? 8 : 5.6,
      anchor,
      fuel,
    });
  }
  return places;
}

/** One shop's share of a wall. */
export interface ShopRun {
  /** Bays it takes, first and one past the last. */
  readonly from: number;
  readonly to: number;
  readonly place: ShopPlace;
}

/**
 * Shares the free bays of one wall among its shops. Each takes the free bay
 * nearest to where it is mapped, then grows sideways while there is room.
 */
export function shareBays(
  wanted: readonly { readonly place: ShopPlace; readonly u: number }[],
  span: number,
  free: readonly boolean[],
): ShopRun[] {
  const owner: number[] = free.map((open) => (open ? -1 : -2));
  const runs = [...wanted]
    .sort((a, b) => a.u - b.u)
    .flatMap(({ place, u }, index) => {
      let best = -1;
      for (let bay = 0; bay < owner.length; bay++)
        if (
          owner[bay] === -1 &&
          (best < 0 || Math.abs((bay + 0.5) * span - u) < Math.abs((best + 0.5) * span - u))
        )
          best = bay;
      if (best < 0) return [];
      owner[best] = index;
      return [{ from: best, to: best + 1, place, index }];
    });
  for (let grew = true; grew;) {
    grew = false;
    for (const run of runs) {
      if ((run.to - run.from + 0.5) * span >= run.place.front) continue;
      const side = owner[run.to] === -1 ? run.to : owner[run.from - 1] === -1 ? run.from - 1 : -1;
      if (side < 0) continue;
      owner[side] = run.index;
      if (side === run.to) run.to++;
      else run.from--;
      grew = true;
    }
  }
  return runs.map(({ from, to, place }) => ({ from, to, place }));
}
