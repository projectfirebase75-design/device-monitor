-- ============================================
-- Tabel devices
-- ============================================
CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_name TEXT NOT NULL,
  client_type TEXT NOT NULL DEFAULT 'url' CHECK (client_type IN ('url','img')),
  client_token TEXT UNIQUE NOT NULL,
  view_token TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting','approved','rejected','ended')),
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  first_clicked_at TIMESTAMPTZ NULL,
  last_seen TIMESTAMPTZ NULL,
  battery_percent REAL NULL,
  is_charging BOOLEAN NULL,
  network_type TEXT NULL,
  created_by_email TEXT NOT NULL,
  expires_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_devices_last_seen ON devices(last_seen DESC);

-- ============================================
-- Tabel signals (WebRTC signaling)
-- ============================================
CREATE TABLE IF NOT EXISTS signals (
  id BIGSERIAL PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('sharer','viewer')),
  signal_type TEXT NOT NULL CHECK (signal_type IN ('offer','answer','ice')),
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_signals_device_id ON signals(device_id, id);

-- ============================================
-- Tabel device_images (snapshot IMG Client)
-- ============================================
CREATE TABLE IF NOT EXISTS device_images (
  id BIGSERIAL PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
  image_data TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('screen_snapshot','camera','upload')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_device_images_device ON device_images(device_id, created_at DESC);

-- ============================================
-- Trigger anti-hapus perangkat yang sudah dikunci
-- ============================================
CREATE OR REPLACE FUNCTION prevent_locked_device_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.is_locked = TRUE THEN
    RAISE EXCEPTION
      'Perangkat "%" sudah pernah dibuka/diklik dan tidak dapat dihapus (is_locked=TRUE).',
      OLD.device_name
      USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_locked_delete ON devices;

CREATE TRIGGER trg_prevent_locked_delete
BEFORE DELETE ON devices
FOR EACH ROW
EXECUTE FUNCTION prevent_locked_device_delete();
