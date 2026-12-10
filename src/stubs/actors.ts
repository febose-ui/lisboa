import type {
  EventBus,
  Pedestrian,
  PedestrianState,
  PedestrianSystem,
  PlayerController,
  PlayerInput,
  PlayerState,
  Vec3,
  Vehicle,
  VehicleInputs,
  VehicleState,
  VehicleSystem,
} from "../contracts";

const zero = { x: 0, y: 0, z: 0 };
const neutralVehicle: VehicleInputs = {
  throttle: 0,
  brake: 0,
  steering: 0,
  handbrake: false,
  horn: false,
};
const neutralPlayer: PlayerInput = {
  forward: 0,
  right: 0,
  lookX: 0,
  lookY: 0,
  sprint: false,
  jump: false,
  interact: false,
};

export function createVehicleSystem(events: EventBus): VehicleSystem {
  const vehicles = new Map<string, Vehicle>();

  return {
    spawn(options) {
      if (vehicles.has(options.id)) throw new Error(`Vehicle already exists: ${options.id}`);
      let state: VehicleState = {
        ...options,
        speedMps: 0,
        integrity: 1,
        driverId: null,
        velocity: zero,
      };
      let inputs = neutralVehicle;
      const vehicle: Vehicle = {
        get state() {
          return state;
        },
        enter(actorId) {
          if (state.driverId !== null) return false;
          state = { ...state, driverId: actorId };
          events.emit("vehicle:enter", { actorId, vehicleId: state.id });
          return true;
        },
        exit(actorId) {
          if (state.driverId !== actorId) return undefined;
          state = { ...state, driverId: null };
          inputs = neutralVehicle;
          events.emit("vehicle:exit", { actorId, vehicleId: state.id });
          return {
            x: state.position.x + Math.cos(state.heading) * 2,
            y: state.position.y,
            z: state.position.z - Math.sin(state.heading) * 2,
          };
        },
        setInputs(next) {
          inputs = next;
        },
        step(deltaSeconds) {
          const brake = inputs.handbrake ? 1 : inputs.brake;
          const speed =
            state.speedMps * Math.exp(-(1 + 8 * brake) * deltaSeconds) +
            inputs.throttle * 17 * deltaSeconds;
          const heading = state.heading - inputs.steering * Math.sign(speed) * deltaSeconds;
          const velocity = { x: -Math.sin(heading) * speed, y: 0, z: -Math.cos(heading) * speed };
          state = {
            ...state,
            heading,
            velocity,
            speedMps: speed,
            position: {
              x: state.position.x + velocity.x * deltaSeconds,
              y: state.position.y,
              z: state.position.z + velocity.z * deltaSeconds,
            },
          };
          events.emit("vehicle:state", state);
        },
      };
      vehicles.set(state.id, vehicle);
      return vehicle;
    },
    get: (id) => vehicles.get(id),
    despawn: (id) => vehicles.delete(id),
  };
}

export function createPedestrianSystem(): PedestrianSystem {
  const pedestrians = new Map<string, Pedestrian>();

  return {
    spawn(options) {
      if (pedestrians.has(options.id)) throw new Error(`Pedestrian already exists: ${options.id}`);
      let state: PedestrianState = { ...options, activity: "idle", velocity: zero };
      let destination: Vec3 | null = null;
      const pedestrian: Pedestrian = {
        get state() {
          return state;
        },
        setDestination(value) {
          destination = value;
          state = { ...state, activity: value ? "walk" : "idle", velocity: zero };
        },
        reactTo() {
          destination = null;
          state = { ...state, activity: "react", velocity: zero };
        },
        step(deltaSeconds) {
          if (!destination) return;
          const dx = destination.x - state.position.x;
          const dz = destination.z - state.position.z;
          const distance = Math.hypot(dx, dz);
          const step = 1.4 * deltaSeconds;
          if (step >= distance) {
            state = { ...state, position: destination, activity: "idle", velocity: zero };
            destination = null;
            return;
          }
          state = {
            ...state,
            heading: Math.atan2(-dx, -dz),
            velocity: { x: (dx * 1.4) / distance, y: 0, z: (dz * 1.4) / distance },
            position: {
              x: state.position.x + (dx * step) / distance,
              y: state.position.y,
              z: state.position.z + (dz * step) / distance,
            },
          };
        },
      };
      pedestrians.set(state.id, pedestrian);
      return pedestrian;
    },
    get: (id) => pedestrians.get(id),
    despawn: (id) => pedestrians.delete(id),
  };
}

export function createPlayer(events: EventBus, position: Vec3, heading: number): PlayerController {
  let state: PlayerState = { position, heading, velocity: zero, grounded: true, mode: "on-foot" };
  let inputs = neutralPlayer;

  return {
    get state() {
      return state;
    },
    setInputs(value) {
      inputs = value;
    },
    teleport(position, heading) {
      state = { ...state, position, heading, velocity: zero };
    },
    step(deltaSeconds) {
      const scale =
        (inputs.sprint ? 5 : 2.8) / Math.max(1, Math.hypot(inputs.right, inputs.forward));
      const heading = state.heading - inputs.lookX;
      const vx = (Math.cos(heading) * inputs.right - Math.sin(heading) * inputs.forward) * scale;
      const vz = (-Math.sin(heading) * inputs.right - Math.cos(heading) * inputs.forward) * scale;
      const velocity = { x: vx, y: 0, z: vz };
      const position = {
        x: state.position.x + vx * deltaSeconds,
        y: state.position.y,
        z: state.position.z + vz * deltaSeconds,
      };
      state = { ...state, position, heading, velocity };
      events.emit("player:move", { position, heading });
    },
  };
}
