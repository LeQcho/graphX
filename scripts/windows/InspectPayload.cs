using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Security.Cryptography;
using System.Text.Json;

// Read the managed and native metadata directly, without running Windows code on the build host.
internal static class InspectPayload
{
    private static void Require(bool expected, string message)
    {
        if (!expected) throw new InvalidDataException(message);
    }

    private static string Digest(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

    private static HashSet<int> Win32ResourceTypes(PEReader pe)
    {
        var entry = pe.PEHeaders.PEHeader.ResourceTableDirectory;
        Require(entry.Size >= 16, "Missing native resources");
        var table = pe.GetSectionData(entry.RelativeVirtualAddress).GetReader();
        table.Offset = 12;
        int named = table.ReadUInt16(), indexed = table.ReadUInt16();
        table.Offset += named * 8;
        var types = new HashSet<int>();
        for (int i = 0; i < indexed; i++)
        {
            types.Add(table.ReadInt32());
            table.ReadInt32();
        }
        return types;
    }

    public static void Main(string[] args)
    {
        using var stream = File.OpenRead(args[0]);
        using var pe = new PEReader(stream);
        var header = pe.PEHeaders;
        Require(header.CoffHeader.Machine == Machine.Amd64 && header.PEHeader.Magic == PEMagic.PE32Plus, "Launcher is not AMD64 PE32+");
        Require(header.PEHeader.Subsystem == Subsystem.WindowsGui && pe.HasMetadata, "Expected a managed Windows GUI assembly");
        var types = Win32ResourceTypes(pe);
        Require(types.IsSupersetOf(new[] {3, 14, 16}), "Missing Windows icon, group icon or version resource");
        var meta = pe.GetMetadataReader();
        var version = meta.GetAssemblyDefinition().Version.ToString();
        Require(version == args[2], "Assembly version mismatch");
        var resource = meta.GetManifestResource(meta.ManifestResources.Single());
        Require(resource.Implementation.IsNil, "Expected embedded manifest resource");
        var block = pe.GetSectionData(header.CorHeader.ResourcesDirectory.RelativeVirtualAddress).GetReader();
        block.Offset = checked((int)resource.Offset);
        var zip = block.ReadBytes(block.ReadInt32());
        var resourceHash = Digest(zip);
        var name = meta.GetString(resource.Name);
        Require(name == resourceHash + ".zip", "Resource hash does not match the launcher's extraction identifier");
        var target = Path.GetFullPath(args[1]);
        Require(!Directory.Exists(target), "Extraction target must be new");
        Directory.CreateDirectory(target);
        var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var manifest = new SortedDictionary<string,string>(StringComparer.Ordinal);
        using (var archive = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read))
        {
            foreach (var file in archive.Entries)
            {
                var relative = file.FullName;
                Require(!relative.Contains('\\') && !relative.Contains(':') && relative.Split('/').All(p => p != "" && p != "." && p != "..") && paths.Add(relative), "Invalid or repeated resource path");
                var output = Path.GetFullPath(Path.Combine(target,relative));
                Require(output.StartsWith(target+Path.DirectorySeparatorChar,StringComparison.Ordinal), "Invalid extraction path");
                Directory.CreateDirectory(Path.GetDirectoryName(output));
                file.ExtractToFile(output);
                manifest.Add(relative,Digest(File.ReadAllBytes(output)));
            }
        }
        using var nodeStream = File.OpenRead(Path.Combine(target,"node.exe"));
        using var node = new PEReader(nodeStream);
        Require(node.PEHeaders.CoffHeader.Machine == Machine.Amd64 && !node.HasMetadata && node.PEHeaders.PEHeader.Magic == PEMagic.PE32Plus, "Expected native Node Windows AMD64");
        var assemblyRefs=meta.AssemblyReferences.Select(h=>meta.GetString(meta.GetAssemblyReference(h).Name)).OrderBy(n=>n).ToArray();
        Require(assemblyRefs.Contains("System.Windows.Forms"),"Missing WinForms assembly reference");
        Console.WriteLine(JsonSerializer.Serialize(new { machine="AMD64",format="PE32+",subsystem="WindowsGui",version,assemblyRefs,
            metadataVersion=meta.MetadataVersion,authenticodeBytes=header.PEHeader.CertificateTableDirectory.Size,
            nativeResourceTypes=types.OrderBy(n=>n),resource=name,node="AMD64 PE32+",fileCount=manifest.Count,filesSHA256=manifest }));
    }
}
