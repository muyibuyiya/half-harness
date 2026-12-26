using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace HalfHarnessSetup
{
    internal static class AssetCleanup
    {
        // Pre-manifest Vite bundles identified in 1.x distributions and upgrades.
        private static readonly string[] Legacy = {
            "562fbc8f8f0cf74576122a1ed04fcfc374702cbebb8b5220dbe55ed15221317a  index-adfbcT1Y.js",
            "3f83f491c515549622d89bf0b958dadf04b2800234be454b5c8945aba60eed34  index-BsFaV7CZ.css",
            "207b15c075f6a5e7b17d711b3a85d169b268a5478e5a190d785980e44acbe9f9  index-BWRJ_s4F.js",
            "87271cd34f45aa46baba8e2e8d9485ebb8aa59374c129ee23e840f1641704d19  index-CAp-lUrC.js",
            "6c6be4a3b7984e55c79e4302130e88b638936bc1163f8751bd95518ee64a3539  index-Chfie3y5.js",
            "9e54d176da654240d755e23dddda9cbd4b5432269fa6ea8293cde026aa787112  index-CQ5RG-FQ.js",
            "962bb30950a67261b6a1f71ca26cd34bf4fd0251c5f9d9cbb0a1a992cdbcccee  index-CSq3m9e_.css",
            "dfd4c576dbced742f9b538f2fe6ae916f844a9e367f69e7b9d13655971097069  index-D76md_Rw.js",
            "8f6c9c8973b59b3e20c9f86746e82651620134ba75c3d25777a89d5f9156b69e  index-DaTh38nl.css",
            "2febdbd011904c5131540741993ab078cc11cdf2c67f397f49aba9bd4b6311cc  index-DpbJbjdI.css",
            "54fc40ca596dd495c2da537d76946d471584c50e4efc375fc5dbb3d3ed367752  index-DZWVfoNh.js",
            "e199102a2de87a4c5b6834823416450af2cbae2934595f5d12109c1bdeba7ca7  index-lWwQe0V9.css",
        };

        private static string DistPath(string target)
        {
            string dir = Path.GetFullPath(target);
            foreach (string segment in new [] { "", "resources", "app", "dist", "assets" })
            {
                dir = Path.Combine(dir, segment);
                if (!Directory.Exists(dir) || (File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0)
                    return null;
            }
            return Path.GetDirectoryName(dir);
        }

        private static void ReadLines(Dictionary<string, string> entries, IEnumerable<string> lines)
        {
            foreach (string line in lines)
            {
                if (Regex.IsMatch(line, @"^[0-9a-f]{64}  [a-zA-Z0-9_-]+-[a-zA-Z0-9_-]{8}\.(js|css)$"))
                    entries[line.Substring(66)] = line.Substring(0, 64);
            }
        }

        public static Dictionary<string, string> Capture(string target)
        {
            var previous = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                string dir = DistPath(target);
                if (dir == null || !File.Exists(Path.Combine(target, "Half Harness.exe"))) return previous;
                ReadLines(previous, Legacy);
                string manifest = Path.Combine(dir, "hh-assets.sha256");
                if (File.Exists(manifest)) ReadLines(previous, File.ReadLines(manifest));
            }
            catch (IOException) { previous.Clear(); }
            catch (UnauthorizedAccessException) { previous.Clear(); }
            return previous;
        }

        public static void Retire(string target, Dictionary<string, string> previous)
        {
            if (previous.Count == 0) return;
            try
            {
                string dir = DistPath(target);
                if (dir == null) return;
                var current = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                ReadLines(current, File.ReadLines(Path.Combine(dir, "hh-assets.sha256")));
                if (current.Count == 0) return;
                foreach (var pair in previous)
                {
                    if (current.ContainsKey(pair.Key)) continue;
                    string file = Path.Combine(dir, "assets", pair.Key);
                    try
                    {
                        if (!File.Exists(file) || (File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) continue;
                        string digest;
                        using (var sha = SHA256.Create())
                        using (var stream = File.OpenRead(file))
                            digest = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
                        if (digest == pair.Value) File.Delete(file);
                    }
                    catch (IOException) { /* Keep locked files. */ }
                    catch (UnauthorizedAccessException) { }
                }
            }
            catch (IOException) { /* Missing manifest: leave existing files untouched. */ }
            catch (UnauthorizedAccessException) { }
        }
    }
}
