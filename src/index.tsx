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
import { QRCodeSVG } from "qrcode.react";

type StatusResult = {
  enabled: boolean;
  password?: string | null;
  url?: string | null;
  home?: string | null;
  user?: string | null;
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
          <div style={{ padding: "8px 16px" }}>
            Enabling will expose your deck's file system via the copyparty fileserver to your Local Network.
            <div style={{ marginTop: "16px" }}>
              A new 6-character password is generated each time you enable the server.
            </div>
          </div>
        </PanelSectionRow>
      )}
      {enabled && (serverUrl || password) && (
        <PanelSectionRow>
          <div style={{ padding: "8px 16px" }}>
            {serverUrl && <div>Reachable at:</div>}
            {serverUrl && password && (
              <QRCodeSVG
                value={`${serverUrl}/?pw=${encodeURIComponent(password)}`}
                size={160}
                level="M"
                marginSize={2}
                aria-label="QR code"
                style={{ display: "block", margin: "2px auto", borderRadius: "4px", maxWidth: "100%" }}
              />
            )}
            {serverUrl && <div>{serverUrl}</div>}
            {password && <div>Password (user '{displayUser}'): {password}</div>}
          </div>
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
