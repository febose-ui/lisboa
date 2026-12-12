import type { GameRuntime } from "./runtime";
import type { PhoneAction } from "../ui/ui";
import type { InteriorActionId } from "../gameplay/interiors";
import { JACKETS, PHOTOS, personalGarage } from "../gameplay/neighbourhood";
import { PLACE_SITES } from "../stubs/lisbon-interiors";
import { fitRankSpot } from "../stubs/lisbon-ranks";
import { groundLanding } from "./ground-landing";
import type { VehicleHandle } from "../vehicles";

export function createNeighbourhood(
  runtime: GameRuntime,
  selectMotor: (car: VehicleHandle) => void,
) {
  const {
    play,
    missions,
    flash,
    tr,
    roadMap,
    player,
    interiors,
    rig,
    motorPool,
    owned,
    motors,
    scene,
    streamer,
    software,
    clock,
    crowd,
  } = runtime;
  if (!missions || !roadMap || !motorPool || !motors) return;
  const book = missions;
  const garage = personalGarage(book);
  const localCar = "personal-car";
  let jacket = -1;
  let registered: string | undefined;
  const noMoney = () => flash(tr("Not enough money", "Saldo insuficiente"));
  const tip = () => PHOTOS[(book.stat("postcards") ?? 0) % PHOTOS.length]!;
  const assignment = () => PHOTOS[book.stat("assignment") ?? -1];
  function service(id: InteriorActionId) {
    switch (id) {
      case "rumour": {
        const spot = tip();
        flash(
          tr(
            `Folha do Rossio pays €12 for a photo at ${spot.name}.`,
            `A Folha do Rossio paga 12 € por uma fotografia em ${spot.name}.`,
          ),
        );
        break;
      }
      case "outfit":
        garage.outfit();
        flash(tr("Jacket changed", "Casaco trocado"));
        break;
      case "photo": {
        const photo = assignment() ?? tip();
        book.setStat("assignment", PHOTOS.indexOf(photo));
        flash(tr(`Photograph ${photo.name} · C · €12`, `Fotografe ${photo.name} · C · 12 €`));
        break;
      }
      case "buy":
        if (garage.car()) return flash(tr("Your garage is full", "A garagem está cheia"));
        if (book.snapshot.moneyEur < 60) return noMoney();
        garage.park("hatchback", 0x94372c);
        registered = undefined;
        book.charge(60);
        flash(tr("Car bought · P to request delivery", "Carro comprado · P para pedir a entrega"));
        break;
      case "upgrade":
        if (!garage.car())
          return flash(tr("Store a car first · P", "Guarde um carro primeiro · P"));
        if (garage.car()?.tuned) return flash(tr("Already tuned", "Já afinado"));
        if (book.snapshot.moneyEur < 25) return noMoney();
        book.setStat("garage:tuned", 1);
        book.charge(25);
        flash(
          tr(
            "Engine +15% · request delivery to collect",
            "Motor +15% · peça a entrega para levantar",
          ),
        );
        break;
    }
    book.autosave();
  }

  function store() {
    if (
      !play.motor ||
      play.vehicle.state.driverId !== "player" ||
      Math.abs(play.vehicle.state.speedMps) > 0.5
    )
      return flash(tr("Stop the car first", "Pare o carro primeiro"));
    const current = play.motor;
    if (
      !garage.park(
        current.type,
        play.motorVisual?.paintColour?.() ?? current.spec.bodyColor,
        current.id === registered && garage.car()?.tuned,
        play.motorVisual?.sedan,
      )
    )
      return flash(
        tr("Only small civilian vehicles fit", "Só há espaço para veículos civis pequenos"),
      );
    registered = current.id;
    book.autosave();
    flash(
      tr(
        "Car registered · P on foot for delivery",
        "Carro registado · P a pé para pedir a entrega",
      ),
    );
  }

  function deliver() {
    const saved = garage.car();
    if (
      !saved ||
      !motors ||
      !motorPool ||
      play.vehicle.state.driverId ||
      interiors?.inside ||
      play.ride ||
      play.ridingBica
    )
      return;
    const origin = player.state.position;
    const point = fitRankSpot(origin, streamer.loaded.values());
    const landing =
      point &&
      groundLanding(
        runtime,
        point,
        point.heading,
        true,
        origin,
        motors.vehicleSpec(saved.model).halfExtents,
      );
    if (
      !landing ||
      motorPool
        .values()
        .some(
          (car) =>
            car.id !== registered &&
            car.id !== localCar &&
            Math.hypot(
              car.state.position.x - landing.position.x,
              car.state.position.z - landing.position.z,
            ) < 4,
        )
    )
      return flash(tr("No space · try another street", "Sem espaço · tente noutra rua"));
    const { position, heading } = landing;
    const old = registered && motorPool.get(registered);
    if (
      old &&
      old.type === saved.model &&
      Boolean((owned.get(old.id)?.visual ?? runtime.traffic?.visual(old.id))?.sedan) === saved.sedan
    ) {
      old.setEngineTune(saved.tuned);
      old.reset(position, heading);
      selectMotor(old);
      play.motorVisual?.setPaint?.(saved.colour);
    } else {
      const previous = owned.get(localCar);
      if (previous) {
        scene.remove(previous.visual.group);
        previous.visual.dispose();
        motorPool.despawn(localCar);
        owned.delete(localCar);
      }
      const car = motorPool.spawn({ id: localCar, type: saved.model, position, heading });
      car.setEngineTune(saved.tuned);
      const visual = motors.createVehicleVisual(saved.model, {
        castShadow: !software,
        sedan: saved.sedan,
      });
      visual.setPaint?.(saved.colour);
      scene.add(visual.group);
      owned.set(localCar, { handle: car, visual });
      registered = localCar;
      selectMotor(car);
    }
    flash(tr("Car delivered to the kerb", "Carro entregue junto ao passeio"));
  }

  function playMusic() {
    const spot = crowd?.buskers.spots.find(
      (s) =>
        s.playing && Math.hypot(s.x - player.state.position.x, s.z - player.state.position.z) < 7,
    );
    if (!spot || play.vehicle.state.driverId)
      return flash(tr("Stand beside a street musician", "Aproxime-se de um músico de rua"));
    const key = "tips:" + spot.id.slice(-54);
    const day = Math.floor(clock.state.elapsedSeconds / 300);
    if (book.stat(key) === day)
      return flash(tr("Come back for the next set", "Volte para o próximo concerto"));
    book.setStat(key, day);
    book.pay(4);
    flash(tr("Shared the musician’s tips · +€4", "Gorjetas partilhadas · +4 €"));
  }

  roadMap.setPhoneActions(() => {
    if (interiors?.inside) return [];
    const commands: PhoneAction[] = [];
    const action = (id: string, label: string, detail: string, run: () => void) =>
      commands.push({ id, label, detail, run });
    const route = (id: string, name: string, label: string, point: { x: number; z: number }) =>
      action(id, name, label, () => roadMap.navigate(point, name));
    action("job", "Inês", tr("Ask for a job", "Pedir trabalho"), () =>
      flash(book.startNextJob() ?? tr("No jobs available", "Não há trabalhos disponíveis")),
    );
    const photo = assignment();
    if (photo)
      route("assignment", photo.name, tr("Photo · C · €12", "Fotografia · C · 12 €"), photo);
    const car = garage.car();
    if (play.vehicle.state.driverId)
      action(
        "store",
        tr("My garage", "A minha garagem"),
        tr(
          "Register current car · replaces saved slot",
          "Registar carro atual · substitui o anterior",
        ),
        store,
      );
    else if (car && !play.ride && !play.ridingBica)
      action(
        "deliver",
        tr("My garage", "A minha garagem"),
        tr("Deliver car", "Entregar carro") + (car.tuned ? " · +15%" : ""),
        deliver,
      );
    if (car)
      action(
        "repaint",
        tr("Paint shop", "Pintura"),
        tr("Repaint registered car · €5", "Pintar carro registado · 5 €"),
        () => {
          if (book.snapshot.moneyEur < 5) return noMoney();
          const colour = garage.repaint();
          if (colour !== undefined && play.motor?.id === registered)
            play.motorVisual?.setPaint?.(colour);
          book.charge(5);
          flash(tr("New finish saved", "Nova pintura guardada"));
        },
      );
    action(
      "music",
      tr("Street music", "Música de rua"),
      tr("Share tips beside a musician", "Partilhar gorjetas junto de um músico"),
      playMusic,
    );
    const performer = crowd?.buskers.spots.find((s) => s.playing);
    if (performer) route("musician", tr("Live set", "Concerto"), "GPS", performer);
    for (const site of PLACE_SITES) {
      const door = interiors?.places.find((p) => p.id === site.id)?.door;
      route(site.id, site.name, "GPS", door ?? site.anchor);
    }
    action("map", tr("Open map", "Abrir mapa"), "GPS", () => void roadMap.toggle());
    return commands;
  });
  return {
    service,
    photo() {
      const site = assignment();
      if (
        !site ||
        interiors?.inside ||
        Math.hypot(player.state.position.x - site.x, player.state.position.z - site.z) > 30
      )
        return;
      book.setStat("assignment", undefined);
      book.setStat("postcards", (book.stat("postcards") ?? 0) + 1);
      book.pay(12);
      flash(tr("Postcard accepted · +€12", "Postal aceite · +12 €"));
    },
    update() {
      const next = book.stat("wardrobe") ?? 0;
      if (jacket === next) return;
      jacket = next;
      rig?.setJacket?.(JACKETS[next] ?? JACKETS[0]!);
      runtime.game.dataset.jacket = String(jacket);
    },
  };
}
