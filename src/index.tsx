import {
  definePlugin,
  PanelSection,
  PanelSectionRow,
  ToggleField,
  ServerAPI,
  staticClasses,
} from "decky-frontend-lib";
import { VFC, useEffect, useState } from "react";
import { FaFolder } from "react-icons/fa";
import { QR_QUIET_ZONE, createQrMatrix, createQrSvgPath } from "./qr";

type StatusResult = {
  enabled: boolean;
  password?: string | null;
  url?: string | null;
  home?: string | null;
  user?: string | null;
};

const QrCode: VFC<{ value: string }> = ({ value }) => {
  try {
    const matrix = createQrMatrix(value);
    const viewBoxSize = matrix.length + QR_QUIET_ZONE * 2;

    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "8px",
          width: "100%",
        }}
      >
        <svg
          role="img"
          aria-label="QR code"
          viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
          style={{
            width: "160px",
            height: "160px",
            background: "#fff",
            borderRadius: "8px",
            padding: "8px",
            maxWidth: "100%",
          }}
        >
          <rect width={viewBoxSize} height={viewBoxSize} fill="#fff" />
          <path d={createQrSvgPath(matrix)} fill="#000" />
        </svg>
      </div>
    );
  } catch {
    return <div>QR code unavailable.</div>;
  }
};

const Content: VFC<{ serverAPI: ServerAPI }> = ({ serverAPI }) => {
  const [enabled, setEnabled] = useState<boolean>(false);
  const [password, setPassword] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [homeDir, setHomeDir] = useState<string | null>(null);
  const [user, setUser] = useState<string | null>(null);

  const refreshStatus = async () => {
    const status = await serverAPI.callPluginMethod<{}, StatusResult>("get_status", {});
    const result = status.result as StatusResult;
    setEnabled(!!result?.enabled);
    setPassword(result?.password ?? null);
    setServerUrl(result?.url ?? null);
    setHomeDir(result?.home ?? null);
    setUser(result?.user ?? null);
  };

  const onToggle = async (value: boolean) => {
    setEnabled(value);
    await serverAPI.callPluginMethod("set_enabled", { enabled: value });
    await refreshStatus();
  };

  useEffect(() => {
    refreshStatus();
  }, []);

  const displayUser = user || "deck";
  const displayHome = homeDir || "/home/deck";
  const passwordText =
    enabled && password
      ? `Password (user '${displayUser}'): ${password}`
      : "A new 6-character password is generated each time you enable the server.";

  return (
    <PanelSection>
      <PanelSectionRow>
        <ToggleField
          label="Enable Copyparty FileServer"
          checked={enabled}
          onChange={onToggle}
        />
      </PanelSectionRow>
      {!enabled && (
        <PanelSectionRow>
          <div>
            Enabling will expose your deck's file system via the copyparty fileserver to your Local Network.
          </div>
        </PanelSectionRow>
      )}
      {!enabled && (
        <PanelSectionRow>
          <div>{passwordText}</div>
        </PanelSectionRow>
      )}
      {enabled && serverUrl && (
        <PanelSectionRow>
          <div>
            <div>Reachable at:</div>
            <QrCode value={serverUrl} />
            <div>{serverUrl}</div>
            <div>{passwordText}</div>
          </div>
        </PanelSectionRow>
      )}
      {enabled && !serverUrl && (
        <PanelSectionRow>
          <div>{passwordText}</div>
        </PanelSectionRow>
      )}
    </PanelSection>
  );
};

export default definePlugin((serverApi: ServerAPI) => {
  return {
    title: <div className={staticClasses.Title}>Copyparty File Server</div>,
    content: <Content serverAPI={serverApi} />,
    icon: <FaFolder />,
    onDismount() {},
  };
});
