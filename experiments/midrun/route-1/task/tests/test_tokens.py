import unittest
from auth.tokens import is_expired

class T(unittest.TestCase):
    def test_past(self):
        self.assertTrue(is_expired({"exp": 100}, now=200))
    def test_future(self):
        self.assertFalse(is_expired({"exp": 300}, now=200))
    def test_exact(self):
        self.assertTrue(is_expired({"exp": 200}, now=200))

if __name__ == "__main__":
    unittest.main()
