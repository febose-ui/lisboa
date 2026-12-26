import { describe, expect, it } from "vitest";
import { AudioLifecycle } from "./lifecycle";
import type { AudioContextPort } from "./lifecycle";

class FakeContext implements AudioContextPort {
  state = "suspended";
  currentTime = 0;
  resumes = 0;
  suspends = 0;
  closes = 0;

  async resume(): Promise<void> {
    this.resumes += 1;
    this.state = "running";
  }

  async suspend(): Promise<void> {
    this.suspends += 1;
    this.state = "suspended";
  }

  async close(): Promise<void> {
    this.closes += 1;
    this.state = "closed";
  }
}

async function until(predicate: () => boolean, label: string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

class InterruptibleContext extends FakeContext {
  readonly listeners = new Set<() => void>();
  failResume = false;

  override async resume(): Promise<void> {
    this.resumes += 1;
    if (this.failResume) throw new Error("interrupted");
    this.state = "running";
    this.emit();
  }

  override async suspend(): Promise<void> {
    this.suspends += 1;
    this.state = "suspended";
    this.emit();
  }

  addEventListener(_type: "statechange", listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: "statechange", listener: () => void): void {
    this.listeners.delete(listener);
  }

  emit(): void {
    for (const listener of this.listeners) listener();
  }
}

class SlowContext extends FakeContext {
  auto = true;
  private finishResume: (() => void) | null = null;
  private finishSuspend: (() => void) | null = null;

  override resume(): Promise<void> {
    this.resumes += 1;
    if (this.auto) {
      this.state = "running";
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.finishResume = () => {
        this.state = "running";
        resolve();
      };
    });
  }

  override suspend(): Promise<void> {
    this.suspends += 1;
    if (this.auto) {
      this.state = "suspended";
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.finishSuspend = () => {
        this.state = "suspended";
        resolve();
      };
    });
  }

  completeResume(): void {
    this.finishResume?.();
    this.finishResume = null;
  }

  completeSuspend(): void {
    this.finishSuspend?.();
    this.finishSuspend = null;
  }
}

describe("AudioLifecycle", () => {
  it("creates no context before a gesture and unlocks once", async () => {
    const target = new EventTarget();
    const context = new FakeContext();
    let created = 0;
    const lifecycle = new AudioLifecycle({
      createContext: () => {
        created += 1;
        return context;
      },
      gestureTarget: target,
    });

    expect(lifecycle.state).toBe("idle");
    expect(lifecycle.locked).toBe(true);
    expect(created).toBe(0);

    target.dispatchEvent(new Event("pointerdown"));
    await until(() => lifecycle.state === "running", "running state");

    expect(created).toBe(1);
    expect(context.resumes).toBe(1);
    expect(lifecycle.context).toBe(context);

    target.dispatchEvent(new Event("keydown"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(created).toBe(1);
    expect(context.resumes).toBe(1);
  });

  it("deduplicates concurrent unlock calls", async () => {
    const context = new FakeContext();
    let created = 0;
    const lifecycle = new AudioLifecycle({
      createContext: () => {
        created += 1;
        return context;
      },
      gestureTarget: null,
      autoUnlock: false,
    });

    const [first, second] = await Promise.all([lifecycle.unlock(), lifecycle.unlock()]);
    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(created).toBe(1);
    expect(context.resumes).toBe(1);
  });

  it("pauses and resumes the same context", async () => {
    const context = new FakeContext();
    const lifecycle = new AudioLifecycle({
      createContext: () => context,
      gestureTarget: null,
      autoUnlock: false,
    });
    await lifecycle.unlock();
    expect(await lifecycle.pause()).toBe(true);
    expect(lifecycle.state).toBe("paused");
    expect(context.suspends).toBe(1);
    expect(await lifecycle.resume()).toBe(true);
    expect(lifecycle.state).toBe("running");
    expect(context.resumes).toBe(2);
    expect(await lifecycle.pause()).toBe(true);
    expect(await lifecycle.resume()).toBe(true);
    expect(context.suspends).toBe(2);
  });

  it("disposes idempotently and removes the gesture listener", async () => {
    const target = new EventTarget();
    const context = new FakeContext();
    let created = 0;
    const lifecycle = new AudioLifecycle({
      createContext: () => {
        created += 1;
        return context;
      },
      gestureTarget: target,
    });
    target.dispatchEvent(new Event("touchstart"));
    await until(() => lifecycle.state === "running", "running state");

    await lifecycle.dispose();
    expect(lifecycle.state).toBe("disposed");
    expect(context.closes).toBe(1);
    expect(lifecycle.context).toBeNull();

    target.dispatchEvent(new Event("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(created).toBe(1);

    await lifecycle.dispose();
    expect(context.closes).toBe(1);
    expect(await lifecycle.unlock()).toBe(false);
  });

  it("does not create a context when resuming before unlock", async () => {
    let created = 0;
    const lifecycle = new AudioLifecycle({
      createContext: () => {
        created += 1;
        return new FakeContext();
      },
      gestureTarget: null,
      autoUnlock: false,
    });
    expect(await lifecycle.resume()).toBe(false);
    expect(created).toBe(0);
    expect(lifecycle.state).toBe("idle");
  });

  it("reports a failed context factory without locking permanently", async () => {
    let attempts = 0;
    const lifecycle = new AudioLifecycle({
      createContext: () => {
        attempts += 1;
        throw new Error("no audio device");
      },
      gestureTarget: null,
      autoUnlock: false,
    });
    expect(await lifecycle.unlock()).toBe(false);
    expect(lifecycle.state).toBe("idle");
    expect(lifecycle.error).toBeInstanceOf(Error);
    expect(attempts).toBe(1);

    expect(await lifecycle.unlock()).toBe(false);
    expect(attempts).toBe(2);
  });

  it("resumes an interrupted context on unlock and recovers on the next gesture", async () => {
    const target = new EventTarget();
    const context = new InterruptibleContext();
    context.state = "interrupted";
    const lifecycle = new AudioLifecycle({
      createContext: () => context,
      gestureTarget: target,
    });
    expect(await lifecycle.unlock()).toBe(true);
    expect(lifecycle.state).toBe("running");
    expect(context.resumes).toBe(1);

    // iOS interrupts the context (call, Siri): the browser refuses an
    // automatic resume, so the lifecycle parks in paused and retries on a gesture.
    context.state = "interrupted";
    context.failResume = true;
    context.emit();
    await until(() => lifecycle.state === "paused", "paused after interruption");
    expect(lifecycle.context).toBe(context);

    context.failResume = false;
    target.dispatchEvent(new Event("pointerdown"));
    await until(() => lifecycle.state === "running", "running after gesture");
    expect(context.resumes).toBe(3);
    expect(context.state).toBe("running");
  });

  it("resume during a pending suspend ends running and pause during a pending resume ends paused", async () => {
    const context = new SlowContext();
    const lifecycle = new AudioLifecycle({
      createContext: () => context,
      gestureTarget: null,
      autoUnlock: false,
    });
    expect(await lifecycle.unlock()).toBe(true);
    context.auto = false;

    const pausing = lifecycle.pause();
    const resuming = lifecycle.resume();
    context.completeSuspend();
    await new Promise((resolve) => setTimeout(resolve, 5));
    context.completeResume();
    await Promise.all([pausing, resuming]);
    expect(lifecycle.state).toBe("running");
    expect(context.state).toBe("running");

    const pausingNow = lifecycle.pause();
    context.completeSuspend();
    expect(await pausingNow).toBe(true);
    expect(lifecycle.state).toBe("paused");

    const resumingAgain = lifecycle.resume();
    const pausingAgain = lifecycle.pause();
    context.completeResume();
    await new Promise((resolve) => setTimeout(resolve, 5));
    context.completeSuspend();
    await Promise.all([resumingAgain, pausingAgain]);
    expect(lifecycle.state).toBe("paused");
    expect(context.state).toBe("suspended");
  });

  it("unlock after pause resumes the same context", async () => {
    const context = new FakeContext();
    const lifecycle = new AudioLifecycle({
      createContext: () => context,
      gestureTarget: null,
      autoUnlock: false,
    });
    expect(await lifecycle.unlock()).toBe(true);
    expect(await lifecycle.pause()).toBe(true);
    expect(lifecycle.state).toBe("paused");
    expect(await lifecycle.unlock()).toBe(true);
    expect(lifecycle.state).toBe("running");
    expect(context.resumes).toBe(2);
    expect(context.suspends).toBe(1);
  });

  it("cannot be resurrected by a pending pause or resume after dispose", async () => {
    for (const pending of ["pause", "resume"] as const) {
      const context = new SlowContext();
      const lifecycle = new AudioLifecycle({
        createContext: () => context,
        gestureTarget: null,
        autoUnlock: false,
      });
      expect(await lifecycle.unlock()).toBe(true);
      context.auto = false;
      if (pending === "resume") {
        const pausing = lifecycle.pause();
        context.completeSuspend();
        expect(await pausing).toBe(true);
      }
      const operation = pending === "pause" ? lifecycle.pause() : lifecycle.resume();
      void operation;
      await lifecycle.dispose();
      expect(lifecycle.state, pending).toBe("disposed");
      if (pending === "pause") context.completeSuspend();
      else context.completeResume();
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(lifecycle.state, pending).toBe("disposed");
      expect(lifecycle.context, pending).toBeNull();
      expect(await lifecycle.unlock(), pending).toBe(false);
      expect(await lifecycle.resume(), pending).toBe(false);
      expect(await lifecycle.pause(), pending).toBe(false);
      expect(lifecycle.state, pending).toBe("disposed");
    }
  });
});
