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
export { registerStreetModels, streetModel } from "./street-models";
export type { StreetModel } from "./street-models";
export { headingToRoad, isCarriageway, nearestRoad, signalApproach, signalPose } from "./roadside";
export type { RoadsidePose, SignalApproach } from "./roadside";
export {
  TREE_SPECIES,
  buildVegetation,
  createTreeGeometry,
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
export { registerTreeModels, setVegetationWind, treeKinds, TRUNK_RADIUS } from "./trees";
export { createPropField, fadeInField, lensClearance } from "./field";
export type { FieldItem, FieldKind, PropField } from "./field";
export { streetKinds } from "./street-kinds";
export type { StreetKind } from "./street-kinds";
export { createPlacer, placeLamps, placeStreetTrees, placeWoodland } from "./placement";
export type { InventoryPoint, PlacedLamp, Placer } from "./placement";
export { createSolidPosts } from "./solids";
export type { SolidPost, SolidPosts } from "./solids";
