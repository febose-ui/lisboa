import { describe, expect, it } from "vitest";
import { translateDynamic } from "./i18n";

const pt = (raw: string): string => translateDynamic(raw, "pt-PT");

describe("dynamic UI localization", () => {
  it("leaves English and unknown strings untouched", () => {
    expect(translateDynamic("WASD walk", "en")).toBe("WASD walk");
    expect(pt("Praça do Comércio")).toBe("Praça do Comércio");
    expect(pt("Rádio Vaga 98.6")).toBe("Rádio Vaga 98.6");
    expect(pt("")).toBe("");
    expect(pt("   ")).toBe("   ");
  });

  it("preserves surrounding whitespace on hint text nodes", () => {
    expect(pt(" walk")).toBe(" andar");
    expect(pt(" enter car")).toBe(" entrar no carro");
    expect(pt(" Kick")).toBe(" Chutar");
    expect(pt(" resume")).toBe(" continuar");
  });

  it("translates every on-foot, driving, map and leash hint", () => {
    expect(pt("WASD walk · Shift run · Space jump · Drag to look · E enter car")).toBe(
      "WASD andar · Shift correr · Space saltar · Drag olhar · E entrar no carro",
    );
    expect(
      pt(
        "WASD drive · Space handbrake · Drag to look · H horn · L lights · X look back · B reset · E exit",
      ),
    ).toBe(
      "WASD conduzir · Space travão de mão · Drag olhar · H buzina · L luzes · X olhar para trás · B reiniciar · E sair",
    );
    expect(pt("WASD walk · Shift run · E enter car")).toBe(
      "WASD andar · Shift correr · E entrar no carro",
    );
    expect(pt("E take police car · WASD walk")).toBe("E apanhar carro da polícia · WASD andar");
    expect(pt("C photo · WASD walk")).toBe("C foto · WASD andar");
    expect(pt("M map · T travel")).toBe("M mapa · T viajar");
    expect(pt("G leash ball")).toBe("G bola com trela");
    expect(pt("G stow")).toBe("G guardar");
    expect(pt("K Kick")).toBe("K chutar");
    expect(pt("R Recall")).toBe("R chamar");
    expect(pt("G Stow")).toBe("G guardar");
    expect(pt("Leash ball")).toBe("Bola com trela");
    expect(pt("Ready")).toBe("Pronta");
    expect(pt("In flight")).toBe("Em voo");
    expect(pt("Taut")).toBe("Esticada");
    expect(pt("Stowed")).toBe("Guardada");
  });

  it("translates transit and Bica hints", () => {
    expect(pt("F board Bica · WASD walk")).toBe("F entrar no Bica · WASD andar");
    expect(pt("Bica · Get off at the next stop")).toBe("Bica · Saia na próxima paragem");
    expect(pt("F get off Bica")).toBe("F sair do Bica");
    expect(pt("F board Bica")).toBe("F entrar no Bica");
    expect(pt("F take in the view · Miradouro")).toBe("F apreciar a vista · Miradouro");
    expect(pt("F or W to look away")).toBe("F ou W para olhar para o lado");
    expect(pt("Driving the 28E · W power · S brake · H bell · G hand back")).toBe(
      "A conduzir o 28E · W acelerar · S travar · H sino · G devolver",
    );
    expect(pt("Driving the 28E · W power · S brake · H bell · G hand back · F get off")).toBe(
      "A conduzir o 28E · W acelerar · S travar · H sino · G devolver · F sair",
    );
    expect(pt("28E · F get off at Rossio")).toBe("28E · F sair em Rossio");
    expect(pt("28E · Next stop: Rossio")).toBe("28E · Próxima paragem: Rossio");
    expect(pt("28E · Next stop: terminus")).toBe("28E · Próxima paragem: terminal");
    expect(pt("F board 28E · WASD walk")).toBe("F entrar em 28E · WASD andar");
    expect(pt("F board Tram 28E · WASD walk")).toBe("F entrar no Elétrico 28E · WASD andar");
    expect(pt("Wait for the next stop: Rossio")).toBe("Aguarde a próxima paragem: Rossio");
    expect(pt("Boarded 28E")).toBe("Entrou em 28E");
    expect(pt("Boarded Tram 28E to Rossio")).toBe("Entrou no Elétrico 28E para Rossio");
    expect(pt("Boarded Ferry Cais do Sodré – Cacilhas to Cacilhas")).toBe(
      "Entrou no Barco Cais do Sodré – Cacilhas para Cacilhas",
    );
    expect(pt("Get off at the next stop before travelling")).toBe(
      "Saia na próxima paragem antes de viajar",
    );
    expect(pt("Get off Bica before travelling")).toBe("Saia do Bica antes de viajar");
    expect(pt("Back to the timetable")).toBe("De volta ao horário");
  });

  it("translates flashes and notices", () => {
    expect(pt("Paused · Esc resume")).toBe("Em pausa · Esc continuar");
    expect(pt("Travelling…")).toBe("A viajar…");
    expect(pt("Tlim-tlim! The 28E wants its track back")).toBe("Tlim-tlim! Deixe os carris livres");
    expect(translateDynamic("Tlim-tlim! The 28E wants its track back", "en")).toBe(
      "Tlim-tlim! Clear the rails",
    );
    expect(pt(" Tlim-tlim! The 28E wants its track back")).toBe(
      " Tlim-tlim! Deixe os carris livres",
    );
    expect(pt("Too fast · Step in front to stop it")).toBe(
      "Demasiado rápido · Ponha-se à frente para o parar",
    );
    expect(pt("No car within reach · Yours is on the minimap")).toBe(
      "Sem carro ao alcance · O seu está no minimapa",
    );
    expect(pt("Busted · Fined €50")).toBe("Apanhado · Multa €50");
    expect(pt("Busted")).toBe("Apanhado");
    expect(pt("Fined €50")).toBe("Multa €50");
    expect(pt("Lose the police before travelling")).toBe("Afaste a polícia antes de viajar");
    expect(pt("Set a waypoint on the map first (M, then click a street)")).toBe(
      "Defina primeiro um destino no mapa (M e clique numa rua)",
    );
    expect(pt("Arrived at the waypoint")).toBe("Chegou ao destino");
    expect(pt("Destination unavailable · Try another street")).toBe(
      "Destino indisponível · Tente outra rua",
    );
    expect(pt("Recovered the car to the road")).toBe("Carro recuperado para a estrada");
    expect(pt("Car freed")).toBe("Carro desencravado");
    expect(pt("Back on the street")).toBe("De volta à rua");
    expect(pt("Car reset")).toBe("Carro reiniciado");
    expect(pt("Back on dry land")).toBe("De volta a terra firme");
    expect(pt("The car is wrecked. Get out and find another (E near a car)")).toBe(
      "O carro está destruído. Saia e encontre outro (E junto a um carro)",
    );
    expect(pt("The engine is smoking: it is losing power")).toBe(
      "O motor está a fumar: está a perder potência",
    );
    expect(pt("Headlights · auto")).toBe("Faróis · automáticos");
    expect(pt("Headlights · on")).toBe("Faróis · ligados");
    expect(pt("Headlights · off")).toBe("Faróis · desligados");
    expect(pt("Miradouro · miradouro 2 of 5 found")).toBe(
      "Miradouro · miradouro 2 de 5 encontrados",
    );
    expect(pt("You have the controls: W power · S brake · H bell · G hand back")).toBe(
      "Tem o controlo: W acelerar · S travar · H sino · G devolver",
    );
  });

  it("translates mission titles, descriptions, objectives and status", () => {
    expect(pt("Taxi fare: Cais do Sodré to Chiado")).toBe(
      "Corrida de táxi: Cais do Sodré a Chiado",
    );
    expect(pt("Belém photo tour")).toBe("Rota fotográfica em Belém");
    expect(pt("Photograph Belém Tower")).toBe("Fotografar a Torre de Belém");
    expect(
      pt(
        "Photograph Belém Tower, the Monument to the Discoveries, Jerónimos and Praça do Comércio. Pays €60.",
      ),
    ).toBe("Fotografe a Torre de Belém, o Padrão, os Jerónimos e a Praça do Comércio. Paga €60.");
    expect(pt("Photograph Belém Tower · 120 m · 30 s · C take photo")).toBe(
      "Fotografar a Torre de Belém · 120 m · 30 s · C tirar foto",
    );
    expect(pt("Mission complete · €60")).toBe("Missão concluída · €60");
    expect(pt("Mission failed")).toBe("Missão falhada");
    expect(pt("Mission saved")).toBe("Missão guardada");
    expect(pt("Mission loaded")).toBe("Missão carregada");
    expect(pt("Mission abandoned")).toBe("Missão abandonada");
    expect(pt("No playable save")).toBe("Sem gravação jogável");
    expect(pt("Save unavailable")).toBe("Gravação indisponível");
    expect(pt("Photograph Belém Tower · 120 m · Mission saved")).toBe(
      "Fotografar a Torre de Belém · 120 m · Missão guardada",
    );
    expect(pt("Wanted level 3 of 5")).toBe("Nível de procurado 3 de 5");
  });

  it("translates transit, interior and flash labels written by the game loop", () => {
    expect(pt("Tram 28E")).toBe("Elétrico 28E");
    expect(pt("F board Tram 28E to Campo de Ourique (Prazeres) · WASD walk")).toBe(
      "F entrar no Elétrico 28E para Campo de Ourique (Prazeres) · WASD andar",
    );
    expect(pt("F board Elevador do Lavra to Rua Câmara Pestana · WASD walk")).toBe(
      "F entrar no Elevador do Lavra para Rua Câmara Pestana · WASD andar",
    );
    expect(pt("Elevador do Lavra · Next stop: Rua Câmara Pestana")).toBe(
      "Elevador do Lavra · Próxima paragem: Rua Câmara Pestana",
    );
    expect(pt("Driving the Elevador do Lavra · W power · S brake · H bell · G hand back")).toBe(
      "A conduzir o Elevador do Lavra · W acelerar · S travar · H sino · G devolver",
    );
    expect(pt("Boarded Elevador do Lavra to Largo da Anunciada")).toBe(
      "Entrou no Elevador do Lavra para Largo da Anunciada",
    );
    expect(pt("Tram 28E · Next stop: Praça Luís de Camões")).toBe(
      "Elétrico 28E · Próxima paragem: Praça Luís de Camões",
    );
    expect(pt("Tram 28E · F get off at Rossio")).toBe("Elétrico 28E · F sair em Rossio");
    expect(pt("Driving the Tram 28E · W power · S brake · H bell · G hand back")).toBe(
      "A conduzir o Elétrico 28E · W acelerar · S travar · H sino · G devolver",
    );
    expect(pt("Boarded Tram 28E to Rossio")).toBe("Entrou no Elétrico 28E para Rossio");
    expect(pt("Ferry Cais do Sodré – Cacilhas")).toBe("Barco Cais do Sodré – Cacilhas");
    expect(pt("F board Ferry Belém – Trafaria to Trafaria (open water) · WASD walk")).toBe(
      "F entrar no Barco Belém – Trafaria para Trafaria (open water) · WASD andar",
    );
    expect(pt("Elevador da Glória to São Pedro de Alcântara")).toBe(
      "Elevador da Glória para São Pedro de Alcântara",
    );
    expect(pt("F enter Mosteiro dos Jerónimos · WASD walk")).toBe(
      "F entrar no Mosteiro dos Jerónimos · WASD andar",
    );
    expect(pt("F leave Castelo de São Jorge · WASD walk")).toBe(
      "F sair do Castelo de São Jorge · WASD andar",
    );
    expect(pt("F ride Elevador de Santa Justa · WASD walk")).toBe(
      "F subir no Elevador de Santa Justa · WASD andar",
    );
    expect(pt("F ride down · Elevador de Santa Justa")).toBe("F descer · Elevador de Santa Justa");
    // In the hint row the key cap is its own <kbd>, so the text node has no key.
    expect(pt(" enter Mosteiro dos Jerónimos")).toBe(" entrar no Mosteiro dos Jerónimos");
    expect(pt("leave Castelo de São Jorge")).toBe("sair do Castelo de São Jorge");
    expect(pt("ride down")).toBe("descer");
    expect(pt("board Bica")).toBe("entrar no Bica");
    expect(pt("enter Elevador de Santa Justa")).toBe("entrar no Elevador de Santa Justa");
    expect(pt("ride Elevador de Santa Justa")).toBe("subir no Elevador de Santa Justa");
    expect(pt("or W to look away")).toBe("ou W para olhar para o lado");
    expect(pt("board Tram 28E to Rossio")).toBe("entrar no Elétrico 28E para Rossio");
    expect(pt("enter Somewhere")).toBe("entrar em Somewhere");
    expect(pt("Hit a pedestrian")).toBe("Atropelou um peão");
    expect(pt("Wait for the lift")).toBe("Aguarde o elevador");
  });

  it("translates shell, loading, radio and map labels", () => {
    expect(pt("Training ground")).toBe("Campo de treino");
    expect(pt("Streamed world preview")).toBe("Pré-visualização do mundo em streaming");
    expect(pt("City view")).toBe("Vista da cidade");
    expect(pt("Street view")).toBe("Vista da rua");
    expect(pt("Map")).toBe("Mapa");
    expect(pt("Loading map…")).toBe("A carregar mapa…");
    expect(pt("Retry map")).toBe("Tentar mapa novamente");
    expect(pt("Enable sound")).toBe("Ligar som");
    expect(pt("Mute sound")).toBe("Silenciar som");
    expect(pt("Radio off")).toBe("Rádio desligada");
    expect(pt("Radio on")).toBe("Rádio ligada");
    expect(pt("Next station")).toBe("Próxima estação");
    expect(pt("Loading Lisboa…")).toBe("A carregar Lisboa…");
    expect(pt("Loading Praça do Comércio…")).toBe("A carregar Praça do Comércio…");
    expect(pt("Preparing the view…")).toBe("A preparar a vista…");
    expect(pt("Try again")).toBe("Tentar novamente");
    expect(pt("Lisboa couldn’t load. Check your connection and try again.")).toBe(
      "Não foi possível carregar Lisboa. Verifique a ligação e tente novamente.",
    );
  });
});
