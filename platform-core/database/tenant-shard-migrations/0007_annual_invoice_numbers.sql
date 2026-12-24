-- Shared tenant-scoped invoice numbers for sales and purchases. Historical rows
-- receive numbers by Algiers-local date, then invoice type and stable ID.
CREATE TABLE IF NOT EXISTS tenant_invoice_number_counters (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  invoice_year INTEGER NOT NULL CHECK (invoice_year BETWEEN 1 AND 9999),
  last_sequence INTEGER NOT NULL CHECK (last_sequence >= 1),
  PRIMARY KEY (tenant_id, invoice_year)
);

CREATE TABLE IF NOT EXISTS tenant_invoice_numbers (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  invoice_id TEXT NOT NULL CHECK (length(invoice_id) BETWEEN 1 AND 128),
  invoice_type TEXT NOT NULL CHECK (invoice_type IN ('sale', 'purchase')),
  invoice_year INTEGER NOT NULL CHECK (invoice_year BETWEEN 1 AND 9999),
  sequence_number INTEGER NOT NULL CHECK (sequence_number >= 1),
  invoice_number TEXT NOT NULL,
  PRIMARY KEY (tenant_id, invoice_id),
  UNIQUE (tenant_id, invoice_year, sequence_number),
  UNIQUE (tenant_id, invoice_number)
);
CREATE INDEX IF NOT EXISTS tenant_invoice_numbers_year_idx
  ON tenant_invoice_numbers (tenant_id, invoice_year, sequence_number);

WITH all_invoices AS (
  SELECT tenant_id, sale_id AS invoice_id, 'sale' AS invoice_type,
    CAST(strftime('%Y', occurred_at, '+1 hour') AS INTEGER) AS invoice_year, occurred_at
  FROM sales
  UNION ALL
  SELECT tenant_id, purchase_id AS invoice_id, 'purchase' AS invoice_type,
    CAST(strftime('%Y', occurred_at, '+1 hour') AS INTEGER) AS invoice_year, occurred_at
  FROM purchases
  UNION ALL
  SELECT b.tenant_id, json_extract(i.value, '$.invoiceId') AS invoice_id,
    json_extract(i.value, '$.type') AS invoice_type,
    CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER) AS invoice_year,
    json_extract(i.value, '$.occurredAt') AS occurred_at
  FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i
  WHERE json_extract(i.value, '$.type') IN ('sale', 'purchase')
), deduped AS (
  SELECT *, ROW_NUMBER() OVER (
    PARTITION BY tenant_id, invoice_id
    ORDER BY datetime(occurred_at), invoice_type
  ) AS duplicate_rank
  FROM all_invoices
  WHERE invoice_id IS NOT NULL AND invoice_year BETWEEN 1 AND 9999
), ranked AS (
  SELECT tenant_id, invoice_id, invoice_type, invoice_year,
    ROW_NUMBER() OVER (
      PARTITION BY tenant_id, invoice_year
      ORDER BY datetime(occurred_at), invoice_type, invoice_id
    ) AS sequence_number
  FROM deduped WHERE duplicate_rank = 1
)
INSERT INTO tenant_invoice_numbers
  (tenant_id, invoice_id, invoice_type, invoice_year, sequence_number, invoice_number)
SELECT tenant_id, invoice_id, invoice_type, invoice_year, sequence_number,
  printf('%03d/%04d', sequence_number, invoice_year)
FROM ranked;

INSERT INTO tenant_invoice_number_counters (tenant_id, invoice_year, last_sequence)
SELECT tenant_id, invoice_year, MAX(sequence_number)
FROM tenant_invoice_numbers
GROUP BY tenant_id, invoice_year
ON CONFLICT (tenant_id, invoice_year) DO UPDATE SET
  last_sequence = MAX(last_sequence, excluded.last_sequence);

CREATE TRIGGER IF NOT EXISTS tenant_invoice_number_after_sale_insert
AFTER INSERT ON sales
BEGIN
  INSERT INTO tenant_invoice_number_counters (tenant_id, invoice_year, last_sequence)
  VALUES (NEW.tenant_id, CAST(strftime('%Y', NEW.occurred_at, '+1 hour') AS INTEGER), 1)
  ON CONFLICT (tenant_id, invoice_year) DO UPDATE SET last_sequence = last_sequence + 1;
  INSERT INTO tenant_invoice_numbers
    (tenant_id, invoice_id, invoice_type, invoice_year, sequence_number, invoice_number)
  SELECT NEW.tenant_id, NEW.sale_id, 'sale', c.invoice_year, c.last_sequence,
    printf('%03d/%04d', c.last_sequence, c.invoice_year)
  FROM tenant_invoice_number_counters c
  WHERE c.tenant_id = NEW.tenant_id
    AND c.invoice_year = CAST(strftime('%Y', NEW.occurred_at, '+1 hour') AS INTEGER);
END;

CREATE TRIGGER IF NOT EXISTS tenant_invoice_number_after_purchase_insert
AFTER INSERT ON purchases
BEGIN
  INSERT INTO tenant_invoice_number_counters (tenant_id, invoice_year, last_sequence)
  VALUES (NEW.tenant_id, CAST(strftime('%Y', NEW.occurred_at, '+1 hour') AS INTEGER), 1)
  ON CONFLICT (tenant_id, invoice_year) DO UPDATE SET last_sequence = last_sequence + 1;
  INSERT INTO tenant_invoice_numbers
    (tenant_id, invoice_id, invoice_type, invoice_year, sequence_number, invoice_number)
  SELECT NEW.tenant_id, NEW.purchase_id, 'purchase', c.invoice_year, c.last_sequence,
    printf('%03d/%04d', c.last_sequence, c.invoice_year)
  FROM tenant_invoice_number_counters c
  WHERE c.tenant_id = NEW.tenant_id
    AND c.invoice_year = CAST(strftime('%Y', NEW.occurred_at, '+1 hour') AS INTEGER);
END;

CREATE TRIGGER IF NOT EXISTS tenant_invoice_number_after_batch_insert
AFTER INSERT ON tenant_invoice_batches
BEGIN
  INSERT INTO tenant_invoice_number_counters (tenant_id, invoice_year, last_sequence)
  SELECT NEW.tenant_id,
    CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER), COUNT(*)
  FROM json_each(NEW.payload_json, '$.invoices') i
  WHERE json_extract(i.value, '$.type') IN ('sale', 'purchase')
  GROUP BY CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER)
  ON CONFLICT (tenant_id, invoice_year) DO UPDATE
    SET last_sequence = last_sequence + excluded.last_sequence;

  INSERT INTO tenant_invoice_numbers
    (tenant_id, invoice_id, invoice_type, invoice_year, sequence_number, invoice_number)
  SELECT NEW.tenant_id, ranked.invoice_id, ranked.invoice_type, ranked.invoice_year,
    counters.last_sequence - yearly.invoice_count + ranked.row_number,
    printf('%03d/%04d', counters.last_sequence - yearly.invoice_count + ranked.row_number, ranked.invoice_year)
  FROM (
    SELECT json_extract(i.value, '$.invoiceId') AS invoice_id,
      json_extract(i.value, '$.type') AS invoice_type,
      CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER) AS invoice_year,
      ROW_NUMBER() OVER (
        PARTITION BY CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER)
        ORDER BY CAST(i.key AS INTEGER)
      ) AS row_number
    FROM json_each(NEW.payload_json, '$.invoices') i
    WHERE json_extract(i.value, '$.type') IN ('sale', 'purchase')
  ) ranked
  JOIN (
    SELECT CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER) AS invoice_year,
      COUNT(*) AS invoice_count
    FROM json_each(NEW.payload_json, '$.invoices') i
    WHERE json_extract(i.value, '$.type') IN ('sale', 'purchase')
    GROUP BY CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER)
  ) yearly ON yearly.invoice_year = ranked.invoice_year
  JOIN tenant_invoice_number_counters counters
    ON counters.tenant_id = NEW.tenant_id AND counters.invoice_year = ranked.invoice_year;
END;

INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0007');
