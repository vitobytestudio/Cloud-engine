import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "validate-provisioning.py"


class ProvisioningTests(unittest.TestCase):
    def check(self, text):
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "wrangler.toml"
            config.write_text(text)
            return subprocess.run(["python3", str(SCRIPT), str(config)], capture_output=True, text=True, check=False)

    def test_valid_target_passes_without_printing_secrets(self):
        result = self.check('''name = "shop-alpha-01"
[vars]
SHOP_ID = "tenant_alpha_0001"
SESSION_SECRET = "do-not-print-this-value"
[[d1_databases]]
binding = "DB"
database_name = "customer-shards-01"
database_id = "123e4567-e89b-42d3-a456-426614174000"
''')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("do-not-print-this-value", result.stdout + result.stderr)

    def test_template_placeholders_are_allowed_only_in_template_mode(self):
        template = Path(__file__).resolve().parents[1] / "wrangler.toml"
        result = subprocess.run(["python3", str(SCRIPT), str(template), "--template"], capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_production_rejects_placeholders_and_demo_mode(self):
        result = self.check('''name = "shop-alpha-01"
[vars]
SHOP_ID = "REPLACE_WITH_UNIQUE_SHOP_ID"
DEMO_MODE = "true"
[[d1_databases]]
binding = "DB"
database_name = "shard"
database_id = "REPLACE_WITH_SHARED_SHARD_D1_DATABASE_ID"
''')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("SHOP_ID", result.stderr)
        self.assertIn("database_id", result.stderr)
        self.assertIn("DEMO_MODE", result.stderr)

    def test_rejects_bad_database_binding_or_id(self):
        result = self.check('''name = "shop-alpha-01"
[vars]
SHOP_ID = "tenant_alpha_0001"
[[d1_databases]]
binding = "OTHER"
database_name = "shard"
database_id = "not-a-uuid"
''')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("binding", result.stderr)
        self.assertIn("database_id", result.stderr)


if __name__ == "__main__":
    unittest.main()
