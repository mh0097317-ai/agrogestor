// Google Drive: listagem de uma pasta autorizada via conta de serviço (somente leitura).
// Não usa SDK: assina o JWT com node:crypto e chama a API REST.
import { createSign } from "node:crypto";

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  md5Checksum?: string;
  canDownload: boolean;
  durationSec?: number;
  commercialLicense: boolean; // appProperties.license === "commercial" ou "#uso-comercial" na descrição
};

export interface DriveSource {
  listFolder(folderId: string): Promise<DriveFile[]>;
  download(fileId: string): Promise<ArrayBuffer>;
}

let override: DriveSource | null = null;
export function __setDriveSource(s: DriveSource | null) {
  override = s;
}

export function driveConfigured(): boolean {
  return !!(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY);
}

export function getDriveSource(): DriveSource {
  if (override) return override;
  if (!driveConfigured()) throw new Error("Google Drive ainda não conectado (conta de serviço não configurada).");
  return googleDrive(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL!, process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY!.replace(/\\n/g, "\n"));
}

function b64url(v: string | Buffer) {
  return Buffer.from(v).toString("base64url");
}

function googleDrive(clientEmail: string, privateKey: string): DriveSource {
  let cached: { token: string; exp: number } | null = null;
  async function token() {
    const now = Math.floor(Date.now() / 1000);
    if (cached && cached.exp - 60 > now) return cached.token;
    const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claim = b64url(
      JSON.stringify({ iss: clientEmail, scope: "https://www.googleapis.com/auth/drive.readonly", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }),
    );
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${claim}`);
    const jwt = `${header}.${claim}.${signer.sign(privateKey).toString("base64url")}`;
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
    });
    if (!res.ok) throw new Error(`Google recusou a conta de serviço (HTTP ${res.status})`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    cached = { token: j.access_token, exp: now + j.expires_in };
    return j.access_token;
  }
  return {
    async listFolder(folderId) {
      if (!/^[A-Za-z0-9_-]{10,}$/.test(folderId)) throw new Error("ID de pasta inválido.");
      const out: DriveFile[] = [];
      let pageToken: string | undefined;
      do {
        const q = new URLSearchParams({
          q: `'${folderId}' in parents and trashed = false`,
          fields: "nextPageToken, files(id,name,mimeType,size,md5Checksum,description,appProperties,capabilities/canDownload,videoMediaMetadata/durationMillis)",
          pageSize: "200",
          supportsAllDrives: "true",
          includeItemsFromAllDrives: "true",
        });
        if (pageToken) q.set("pageToken", pageToken);
        const res = await fetch(`https://www.googleapis.com/drive/v3/files?${q}`, { headers: { authorization: `Bearer ${await token()}` } });
        if (!res.ok) throw new Error(`Drive: não foi possível listar a pasta (HTTP ${res.status}). Compartilhe a pasta com a conta de serviço.`);
        const j = (await res.json()) as { nextPageToken?: string; files: Array<Record<string, any>> };
        for (const f of j.files) {
          if (f.mimeType === "application/vnd.google-apps.folder") continue;
          out.push({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            size: f.size,
            md5Checksum: f.md5Checksum,
            canDownload: f.capabilities?.canDownload !== false,
            durationSec: f.videoMediaMetadata?.durationMillis ? Math.round(Number(f.videoMediaMetadata.durationMillis) / 1000) : undefined,
            commercialLicense: f.appProperties?.license === "commercial" || /#uso-comercial/i.test(f.description ?? ""),
          });
        }
        pageToken = j.nextPageToken;
      } while (pageToken);
      return out;
    },
    async download(fileId) {
      const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
        headers: { authorization: `Bearer ${await token()}` },
      });
      if (!res.ok) throw new Error(`Drive: download recusado (HTTP ${res.status})`);
      return res.arrayBuffer();
    },
  };
}
