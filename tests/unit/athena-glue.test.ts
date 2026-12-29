import { describe, expect, it } from "vitest";
import {
  athenaQueryFormError,
  athenaQueryStateIndicator,
  athenaWorkGroupFormError,
  buildGlueSerdeConfig,
  glueCrawlerFormError,
  glueIdentifierError,
  glueJobFormError,
  glueStateIndicator,
  glueTableFormError,
  parseAthenaResultSet,
  s3ObjectHrefFromUri,
  STARTER_ATHENA_QUERIES,
} from "@/lib/athena-glue";

describe("Glue SerDe presets & S3 URI linking", () => {
  it("builds valid Hive/Glue SerDe configs for csv, tsv, json, and parquet", () => {
    expect(buildGlueSerdeConfig("csv")).toMatchObject({
      classification: "csv",
      serdeLibrary: "org.apache.hadoop.hive.serde2.lazy.LazySimpleSerDe",
      serdeParams: { "field.delim": "," },
    });
    expect(buildGlueSerdeConfig("csv", "|").serdeParams["field.delim"]).toBe("|");
    expect(buildGlueSerdeConfig("tsv").serdeParams["field.delim"]).toBe("\t");
    expect(buildGlueSerdeConfig("json")).toMatchObject({
      classification: "json",
      serdeLibrary: "org.openx.data.jsonserde.JsonSerDe",
    });
    expect(buildGlueSerdeConfig("parquet")).toMatchObject({
      classification: "parquet",
      serdeLibrary: "org.apache.hadoop.hive.ql.io.parquet.serde.ParquetHiveSerDe",
    });
  });

  it("maps S3 URIs to bucket and object console URLs", () => {
    expect(s3ObjectHrefFromUri("s3://my-lake/orders/")).toBe("/s3/buckets/my-lake");
    expect(s3ObjectHrefFromUri("s3://my-lake/results/q1.csv")).toBe(
      "/s3/buckets/my-lake/object?key=results%2Fq1.csv",
    );
    expect(s3ObjectHrefFromUri("https://example.com")).toBeNull();
    expect(s3ObjectHrefFromUri(undefined)).toBeNull();
  });
});

describe("Athena result set parser & indicators", () => {
  it("strips the header row for SELECT results and preserves empty DDL results", () => {
    const parsedSelect = parseAthenaResultSet({
      columns: [
        { name: "customer", type: "varchar" },
        { name: "total", type: "double" },
      ],
      rawRows: [
        ["customer", "total"],
        ["Ada", "200.0"],
        ["Grace", "250.0"],
      ],
    });
    expect(parsedSelect.rows).toEqual([
      ["Ada", "200.0"],
      ["Grace", "250.0"],
    ]);

    const parsedDdl = parseAthenaResultSet({ columns: [], rawRows: [] });
    expect(parsedDdl.rows).toEqual([]);
  });

  it("maps Athena query and Glue lifecycle states", () => {
    expect(athenaQueryStateIndicator("SUCCEEDED").type).toBe("success");
    expect(athenaQueryStateIndicator("RUNNING").type).toBe("in-progress");
    expect(athenaQueryStateIndicator("QUEUED").type).toBe("pending");
    expect(athenaQueryStateIndicator("FAILED").type).toBe("error");
    expect(athenaQueryStateIndicator("CANCELLED").type).toBe("stopped");

    expect(glueStateIndicator("READY").type).toBe("success");
    expect(glueStateIndicator("RUNNING").type).toBe("in-progress");
    expect(glueStateIndicator("STARTING").type).toBe("in-progress");
    expect(glueStateIndicator("FAILED").type).toBe("error");
    expect(glueStateIndicator("DISABLED").type).toBe("stopped");
  });
});

describe("Athena & Glue validators and starter queries", () => {
  it("validates Glue identifiers, tables, crawlers, and ETL jobs", () => {
    expect(glueIdentifierError("sales_db", "Database name")).toBeNull();
    expect(glueIdentifierError("", "Database name")).toMatch(/Enter/);
    expect(glueIdentifierError("bad db!", "Database name")).toMatch(/letters/);

    expect(
      glueTableFormError({
        databaseName: "sales_db",
        name: "orders",
        location: "s3://lake-bkt/orders/",
        columns: [
          { name: "id", type: "int" },
          { name: "customer", type: "string" },
        ],
      }),
    ).toBeNull();
    expect(
      glueTableFormError({
        databaseName: "sales_db",
        name: "orders",
        location: "http://not-s3",
        columns: [{ name: "id", type: "int" }],
      }),
    ).toMatch(/s3:\/\//);
    expect(
      glueTableFormError({
        databaseName: "sales_db",
        name: "orders",
        location: "s3://lake-bkt/orders/",
        columns: [
          { name: "id", type: "int" },
          { name: "ID", type: "string" },
        ],
      }),
    ).toMatch(/Duplicate/);

    expect(
      glueCrawlerFormError({ name: "c1", databaseName: "sales_db", s3Target: "s3://lake-bkt/events/" }),
    ).toBeNull();
    expect(glueCrawlerFormError({ name: "c1", databaseName: "sales_db", s3Target: "bad" })).toMatch(/S3 target/);

    expect(glueJobFormError({ name: "etl1", scriptLocation: "s3://lake-bkt/scripts/job.py" })).toBeNull();
    expect(glueJobFormError({ name: "etl1", scriptLocation: "" })).toMatch(/S3 script/);
  });

  it("validates Athena workgroups, queries, and starter queries without Hive CREATE EXTERNAL TABLE", () => {
    expect(athenaWorkGroupFormError({ name: "analytics-wg", outputLocation: "s3://res-bkt/out/" })).toBeNull();
    expect(athenaWorkGroupFormError({ name: "bad wg!", outputLocation: "" })).toMatch(/1–128/);
    expect(athenaWorkGroupFormError({ name: "wg", outputLocation: "http://bad" })).toMatch(/s3:\/\//);
    expect(athenaQueryFormError({ queryString: "SELECT 1" })).toBeNull();
    expect(athenaQueryFormError({ queryString: "   " })).toMatch(/SQL query/);

    expect(STARTER_ATHENA_QUERIES.length).toBeGreaterThanOrEqual(4);
    for (const q of STARTER_ATHENA_QUERIES) {
      expect(q.sql.toUpperCase()).not.toContain("CREATE EXTERNAL TABLE");
    }
  });
});
