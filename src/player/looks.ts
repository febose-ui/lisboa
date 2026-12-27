import type { ArtFile } from "../art/mesh";
import type { PlayerLook } from "./appearance";
import type { CharacterId } from "./roster";

interface CastMember {
  readonly look: PlayerLook;
  /** Body scale against the courier's 1.8 m. */
  readonly stature: number;
}

/** Everyone but Rui. `art` is `src/art/cast.json`, which loads after the first frame. */
export function castMember(id: Exclude<CharacterId, "rui">, art: ArtFile): CastMember {
  if (id === "amelia")
    return {
      stature: 0.945,
      look: {
        outfit: "tram",
        art,
        prefix: "amelia-",
        slim: true,
        jacket: "#d9a02c",
        ribbing: "#22304a",
        trousers: "#2a3448",
        skin: "#cb9a7b",
        hair: "#553a29",
        shoe: { sole: "#26231f", upper: "#2c2a2b", trim: "#1f1d1e" },
      },
    };
  return {
    stature: 0.925,
    look: {
      outfit: "fado",
      art,
      prefix: "ines-",
      slim: true,
      jacket: "#26232b",
      ribbing: "#1f1c24",
      trousers: "#221f27",
      skin: "#d2a283",
      hair: "#231d1b",
      shoe: { sole: "#1b181a", upper: "#241c1f", trim: "#1b1517" },
    },
  };
}
