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
});
