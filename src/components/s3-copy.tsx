"use client";

import { useState } from "react";
import { CopySettings, encryptionSetting, type EncryptionChoice } from "@/components/s3";
import { metadataError, s3TagsError, type CopySettingsMode, type MetadataEntry, type ObjectSettings, type TagPair } from "@/lib/s3";

/** State for "Additional copy settings", shared by Copy, Move and Rename. */
export function useCopySettings() {
  const [mode, setMode] = useState<CopySettingsMode>("source");
  const [storageClass, setStorageClass] = useState("STANDARD");
  const [encryption, setEncryption] = useState<EncryptionChoice>({ mode: "bucket" });
  const [tags, setTags] = useState<TagPair[]>([]);
  const [metadata, setMetadata] = useState<MetadataEntry[]>([]);
  const settings: ObjectSettings =
    mode === "specify" ? { storageClass, encryption: encryptionSetting(encryption), tags, metadata } : {};
  const error = mode === "specify" ? (s3TagsError(tags, 10) ?? metadataError(metadata)) : null;
  const form = (
    <CopySettings
      mode={mode}
      onMode={setMode}
      storageClass={storageClass}
      onStorageClass={setStorageClass}
      encryption={encryption}
      onEncryption={setEncryption}
      tags={tags}
      onTags={setTags}
      metadata={metadata}
      onMetadata={setMetadata}
    />
  );
  return { mode, settings, error, form };
}
