import { describe, expect, it } from "vitest";
import { STRINGS } from "../strings";
import { destinationKindKey, isPhoneTab, PHONE_TABS } from "./phone";

describe("phone tabs", () => {
  it("accepts only its own tabs", () => {
    expect(PHONE_TABS.map((tab) => tab.id)).toEqual(["gps", "messages", "about"]);
    expect(isPhoneTab("messages")).toBe(true);
    expect(isPhoneTab("settings")).toBe(false);
    expect(isPhoneTab(undefined)).toBe(false);
  });

  it("labels every tab in both languages", () => {
    for (const tab of PHONE_TABS) {
      expect(STRINGS.en[tab.key]).toBeTruthy();
      expect(STRINGS["pt-PT"][tab.key]).toBeTruthy();
    }
  });

  it("names mission and service destinations and leaves plain GPS points unlabelled", () => {
    expect(destinationKindKey("mission")).toBe("mission");
    expect(destinationKindKey("service")).toBe("roadService");
    expect(destinationKindKey("gps")).toBeUndefined();
    expect(destinationKindKey(undefined)).toBeUndefined();
  });
});
