/**
 * W06 props runtime: reusable Praça furniture and instanced Lisbon vegetation.
 *
 * The landmark models own the monuments; this folder owns everything around
 * them. All geometry is original, merged and instanced so furniture and trees
 * cost one or two draw calls per prop type / species.
 */
export { buildPracaFurniture, disposePracaFurniture, pracaFurnitureLayout } from "./furniture";
export type {
  BuiltFurniture,
  FurnitureLayout,
  FurnitureOptions,
  FurnitureStats,
  PracaFurnitureLayoutOptions,
  PropPlacement,
} from "./furniture";
export {
  TREE_SPECIES,
  buildVegetation,
  createTreeGeometry,
  createVegetationLibrary,
  disposeVegetation,
  mulberry32,
  scatterTrees,
} from "./vegetation";
export type {
  BuiltVegetation,
  TreeInstance,
  TreeScatterOptions,
  TreeSpecies,
  VegetationOptions,
  VegetationStats,
} from "./vegetation";
