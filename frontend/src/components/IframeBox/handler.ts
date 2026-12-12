import { useRemoteNode } from "@/hooks/useRemoteNode";
import { setSettingInfo, settingInfo } from "@/services/apis";
import { requestBuyInstance } from "@/services/apis/redeem";
import { setUserApiKey } from "@/services/apis/user";
import { useAppConfigStore } from "@/stores/useAppConfigStore";
import { useAppStateStore } from "@/stores/useAppStateStore";
import { openIframeModal } from "../IframeModal/useIframeModal";

export interface RemoteAppDaemon {
  nodeId: number;
  nickname: string;
  panelAddr: string;
  panelKey: string;
  daemonId: string;
  daemonAddr: string;
  daemonKey: string;
}

interface ReportBuyInstanceData {
  code: string;
  username: string;
  product: IBusinessProductInfo;
}

export type IframeRouterHandler<T = any> = (
  // eslint-disable-next-line no-unused-vars
  data: T
) => Promise<any>;

export async function autoOpenUserApiKey() {
  const { execute } = setUserApiKey();
  const { state, updateUserInfo } = useAppStateStore();
  if (state.userInfo?.apiKey) {
    return {
      apiKey: state.userInfo?.apiKey
    };
  }
  await execute({
    data: {
      enable: true
    },
    forceRequest: true,
    errorAlert: true
  });
  await updateUserInfo();
  return {
    apiKey: state.userInfo?.apiKey
  };
}

export async function getUserInfo() {
  const { state } = useAppStateStore();
  return state.userInfo;
}

export const iframeRouters: Record<string, IframeRouterHandler<any>> = {
  MainAppInfo: async () => {
    const { isDarkTheme } = useAppConfigStore();
    try {
      const { apiKey } = await autoOpenUserApiKey();
      const userInfo = await getUserInfo();
      const setting = await settingInfo().execute();
      return {
        isDarkMode: isDarkTheme.value,
        // panelId retired with the redeem platform; empty keeps the wire
        // shape compatible with old embed hosts.
        panelId: "",
        code: setting.value?.registerCode || "",
        userInfo: { ...JSON.parse(JSON.stringify(userInfo)), apiKey }
      };
    } catch (err: any) {
      console.warn(`MainAppInfo error, we will use default config:`, err?.message);
      return {
        isDarkMode: isDarkTheme.value,
        panelId: "",
        code: "",
        userInfo: null
      };
    }
  },
  OpenNewIframePage: async (data: any) => {
    openIframeModal({
      src: data
    });
    return true;
  },
  GetRemoteAppDaemons: async () => {
    const { apiKey } = await autoOpenUserApiKey();

    const { refresh: fetchRemoteAppDaemons } = useRemoteNode();
    const daemonList = await fetchRemoteAppDaemons(true);
    return daemonList.remote.map((v) => {
      return {
        nickname: v.remarks || `Daemon: ${v.ip}:${v.port}`,
        panelKey: apiKey,
        daemonId: v.uuid,
        nodeId: null,
        panelAddr: "",
        daemonAddr: "",
        daemonKey: ""
      };
    });
  },
  UpdatePanelSettings: async (data: any) => {
    const originSetting = await settingInfo().execute();
    if (!originSetting.value) throw new Error("Panel settings not found");
    await setSettingInfo().execute({
      data: {
        ...originSetting.value,
        // panelId is retired server-side; never write an embed-provided value.
        registerCode: originSetting.value.registerCode || data?.registerCode
      }
    });
    return true;
  },

  BuyInstance: async (data: ReportBuyInstanceData) => {
    const res = await requestBuyInstance().execute({
      data: {
        ...data.product,
        code: data.code,
        username: data.username,
        daemonId: data.product.daemonUuid || ""
      }
    });
    return JSON.parse(JSON.stringify(res.value));
  }
};
