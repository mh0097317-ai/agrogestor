// Verificação de cada arquivo importado. Função pura: recebe a lista e o que já existe.
import type { DriveFile } from "../drive";
import type { VideoSettings } from "../config";

export type Issue = { code: string; message: string; warn?: boolean };
export type CheckedFile = DriveFile & { status: "PENDING_REVIEW" | "INVALID" | "DUPLICATE"; issues: Issue[] };

export function checkFiles(
  files: DriveFile[],
  existing: { sourceFileIds: Set<string>; md5s: Set<string> },
  settings: Pick<VideoSettings, "maxFileMB" | "allowedMime">,
): CheckedFile[] {
  const seenIds = new Set<string>();
  const seenMd5 = new Set<string>();
  const maxBytes = settings.maxFileMB * 1024 * 1024;
  return files.map((f) => {
    const issues: Issue[] = [];
    let dup = false;
    if (existing.sourceFileIds.has(f.id) || seenIds.has(f.id)) {
      dup = true;
      issues.push({ code: "dup_id", message: "Arquivo já importado antes." });
    } else if (f.md5Checksum && (existing.md5s.has(f.md5Checksum) || seenMd5.has(f.md5Checksum))) {
      dup = true;
      issues.push({ code: "dup_md5", message: "Conteúdo idêntico a outro vídeo (mesmo checksum)." });
    }
    seenIds.add(f.id);
    if (f.md5Checksum) seenMd5.add(f.md5Checksum);

    if (!f.canDownload) issues.push({ code: "no_download", message: "Sem permissão de download no Drive." });
    if (!settings.allowedMime.includes(f.mimeType)) {
      issues.push({ code: "format", message: `Formato ${f.mimeType || "desconhecido"} não aceito. Use MP4 (H.264/AAC).` });
    }
    const size = f.size ? Number(f.size) : NaN;
    if (!Number.isFinite(size) || size <= 0) issues.push({ code: "size_unknown", message: "Tamanho desconhecido ou arquivo vazio." });
    else if (size > maxBytes) {
      issues.push({ code: "too_large", message: `Acima de ${settings.maxFileMB} MB (limite da Bot API). Comprima ou divida o vídeo.` });
    }
    if (!f.commercialLicense) {
      issues.push({ code: "license", warn: true, message: "Sem marca #uso-comercial no arquivo: a aprovação exige sua declaração de autorização comercial." });
    }
    const status = dup ? "DUPLICATE" : issues.some((i) => !i.warn) ? "INVALID" : "PENDING_REVIEW";
    return { ...f, status, issues };
  });
}
