import { describe, expect, it } from "vitest";
import {
  autoScalingError,
  buildFilterExpression,
  capacityError,
  defaultIndexName,
  filterError,
  formToItem,
  fromPlain,
  itemsToCsv,
  itemToForm,
  newFormAttribute,
  plainToItem,
  sizeLabel,
  tagsError,
  toPlain,
  type Filter,
  type KeyAttribute,
} from "@/lib/dynamodb";

const keys: KeyAttribute[] = [
  { name: "id", type: "S" },
  { name: "n", type: "N" },
];
const filter = (f: Partial<Filter>): Filter => ({ attribute: "a", type: "S", condition: "=", value: "x", ...f });

describe("DynamoDB names and limits", () => {
  it("suggests index names from the keys", () => {
    expect(defaultIndexName("pk")).toBe("pk-index");
    expect(defaultIndexName("pk", "sk")).toBe("pk-sk-index");
  });

  it("checks auto scaling and capacity", () => {
    expect(autoScalingError({ min: 1, max: 10, target: 70 }, "Read")).toBeNull();
    expect(autoScalingError({ min: 0, max: 10, target: 70 }, "Read")).toMatch(/minimum/);
    expect(autoScalingError({ min: 20, max: 10, target: 70 }, "Read")).toMatch(/more than the maximum/);
    expect(autoScalingError({ min: 1, max: 10, target: 95 }, "Read")).toMatch(/target utilization/);
    expect(capacityError(5, "Read")).toBeNull();
    expect(capacityError(0, "Read")).not.toBeNull();
    expect(capacityError(1.5, "Read")).not.toBeNull();
  });

  it("checks tags", () => {
    expect(tagsError([{ key: "env", value: "dev" }])).toBeNull();
    expect(tagsError([{ key: "aws:x", value: "" }])).toMatch(/aws:/);
    expect(tagsError([{ key: "a", value: "" }, { key: "a", value: "" }])).toMatch(/more than once/);
  });

  it("formats sizes the way the console does", () => {
    expect(sizeLabel(undefined)).toBe("-");
    expect(sizeLabel(512)).toBe("512 bytes");
    expect(sizeLabel(1500)).toBe("1.5 kilobytes");
    expect(sizeLabel(2_000_000)).toBe("2.0 megabytes");
  });
});

describe("DynamoDB filters", () => {
  it("validates filter values by type", () => {
    expect(filterError(filter({}))).toBeNull();
    expect(filterError(filter({ attribute: "" }))).toMatch(/attribute name/);
    expect(filterError(filter({ type: "N", value: "abc" }))).toMatch(/number/);
    expect(filterError(filter({ type: "BOOL", value: "yes" }))).toMatch(/true or false/);
    expect(filterError(filter({ condition: "between", value2: "" }))).toMatch(/both values/);
    expect(filterError(filter({ condition: "exists", value: "" }))).toBeNull();
    expect(filterError(filter({ type: "NULL", condition: "contains" }))).toMatch(/Null/);
  });

  it("builds an expression with placeholders", () => {
    expect(buildFilterExpression([])).toBeNull();
    const r = buildFilterExpression([
      filter({ attribute: "price", type: "N", condition: "between", value: "1", value2: "9" }),
      filter({ attribute: "title", condition: "begins_with", value: "The" }),
      filter({ attribute: "gone", condition: "not_exists", value: "" }),
    ])!;
    expect(r.expression).toBe("#f0 BETWEEN :f0 AND :f0b AND begins_with(#f1, :f1) AND attribute_not_exists(#f2)");
    expect(r.names).toEqual({ "#f0": "price", "#f1": "title", "#f2": "gone" });
    expect(r.values).toEqual({ ":f0": { N: "1" }, ":f0b": { N: "9" }, ":f1": { S: "The" } });
  });
});

describe("DynamoDB JSON conversion", () => {
  it("round-trips plain JSON", () => {
    const plain = { id: "a", n: 2, ok: true, none: null, list: [1, "x"], map: { deep: { v: 1.5 } } };
    const item = plainToItem(plain);
    expect(item.n).toEqual({ N: "2" });
    expect(item.list).toEqual({ L: [{ N: "1" }, { S: "x" }] });
    expect(Object.fromEntries(Object.entries(item).map(([k, v]) => [k, toPlain(v)]))).toEqual(plain);
  });

  it("shows sets as plain lists", () => {
    expect(toPlain({ NS: ["1", "2"] })).toEqual([1, 2]);
    expect(toPlain({ SS: ["a"] })).toEqual(["a"]);
  });

  it("rejects what plain JSON can't hold", () => {
    expect(() => plainToItem([1])).toThrow(/JSON object/);
    expect(() => fromPlain(Infinity)).toThrow(/finite/);
  });
});

describe("DynamoDB item form", () => {
  it("builds an item from form rows, nested ones included", () => {
    const id = { ...newFormAttribute("S", "id"), text: "a" };
    const n = { ...newFormAttribute("N", "n"), text: " 5 " };
    const m = { ...newFormAttribute("M", "m"), children: [{ ...newFormAttribute("SS", "tags"), items: ["x", "y"] }] };
    const r = formToItem([id, n, m], keys);
    expect(r).toEqual({ item: { id: { S: "a" }, n: { N: "5" }, m: { M: { tags: { SS: ["x", "y"] } } } } });
  });

  it("names the first problem", () => {
    const id = { ...newFormAttribute("S", "id"), text: "a" };
    expect(formToItem([id, newFormAttribute("S", "")], [keys[0]])).toEqual({ error: "The item: every attribute needs a name." });
    expect("error" in formToItem([id, { ...newFormAttribute("S", "id"), text: "b" }], [keys[0]])).toBe(true);
    expect("error" in formToItem([newFormAttribute("S", "other")], [keys[0]])).toBe(true);
  });

  it("round-trips an item through the form", () => {
    const item = { id: { S: "a" }, n: { N: "1" }, l: { L: [{ BOOL: false }, { NULL: true as const }] } };
    expect(formToItem(itemToForm(item), keys)).toEqual({ item });
  });
});

describe("DynamoDB CSV", () => {
  it("puts keys first and quotes where needed", () => {
    const csv = itemsToCsv(
      [
        { extra: { S: 'say "hi", ok' }, id: { S: "a" }, n: { N: "1" } },
        { id: { S: "b" }, n: { N: "2" }, more: { BOOL: true } },
      ],
      keys,
    );
    expect(csv).toBe('id,n,extra,more\na,1,"say ""hi"", ok",\nb,2,,true\n');
  });
});
