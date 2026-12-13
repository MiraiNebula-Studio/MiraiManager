<script setup lang="ts">
import CardPanel from "@/components/CardPanel.vue";
import { useAppRouters } from "@/hooks/useAppRouters";
import {
  getInitLanguage,
  initInstallPageFlow,
  setLanguage,
  SUPPORTED_LANGS,
  t,
  toStandardLang
} from "@/lang/i18n";
import { panelInstall, ssoBootstrapInstall } from "@/services/apis";
import { updatePassword } from "@/services/apis/user";
import { useAppStateStore } from "@/stores/useAppStateStore";
import { reportErrorMsg } from "@/tools/validator";
import { ArrowRightOutlined } from "@ant-design/icons-vue";
import { message } from "ant-design-vue";
import type { FormInstance } from "ant-design-vue";
import { onMounted, reactive, ref } from "vue";
import { useRoute } from "vue-router";

const skeletons = [
  { span: 6, rows: 4 },
  { span: 6, rows: 4 },
  { span: 6, rows: 4 },
  { span: 6, rows: 4 },
  { span: 24, rows: 9 },
  { span: 8, rows: 6 },
  { span: 16, rows: 6 },
  { span: 8, rows: 6 },
  { span: 16, rows: 6 }
];

const { updateUserInfo, updatePanelStatus, state: appState } = useAppStateStore();

const step = ref(0);
const { toPage } = useAppRouters();
const formRef = ref<FormInstance>();
const formData = reactive({
  username: "",
  password: "",
  language: getInitLanguage()
});

// MiraiAccount bootstrap (creates the super administrator via IdP login):
// save Client ID/Secret -> panel enables SSO -> browser follows the redirect
// into the authorize flow -> callback provisions the * holder.
const adminMode = ref<"mirai" | "local">("mirai");
const miraiForm = reactive({
  clientId: "",
  clientSecret: ""
});
const miraiFormRef = ref<FormInstance>();
const miraiLoading = ref(false);

const { execute: createAdminUser } = panelInstall();
const installLoading = ref(false);
const createUser = async () => {
  try {
    installLoading.value = true;
    await formRef.value?.validate();
    await createAdminUser({
      data: formData
    });
    await updatePanelStatus();
    await updateUserInfo();
    step.value++;
  } catch (err: any) {
    err.errorFields?.forEach((field: any) => {
      field?.errors?.forEach((error: any) => {
        reportErrorMsg(error);
      });
    });
  } finally {
    installLoading.value = false;
  }
};

const { execute: bootstrapViaMirai } = ssoBootstrapInstall();
const createSuperViaMirai = async () => {
  try {
    miraiLoading.value = true;
    await miraiFormRef.value?.validate();
    // The API only SAVES the credentials and enables SSO (its 302 would be
    // followed by XHR, breaking CORS) — after it succeeds we navigate the
    // browser ourselves, the same way LoginCard initiates SSO login.
    await bootstrapViaMirai({
      data: {
        clientId: miraiForm.clientId.trim(),
        clientSecret: miraiForm.clientSecret.trim()
      }
    });
    window.location.href = "/api/auth/sso/authorize";
  } catch (err: any) {
    err.errorFields?.forEach((field: any) => {
      field?.errors?.forEach((error: any) => {
        reportErrorMsg(error);
      });
    });
    reportErrorMsg(err?.message ?? err);
  } finally {
    miraiLoading.value = false;
  }
};

const setLang = (lang: string) => {
  lang = toStandardLang(lang);
  initInstallPageFlow(lang);
  setLanguage(formData.language, false);
};

const toOverview = () => {
  toPage({
    path: "/",
    query: {
      from_install: 1
    }
  }).then(() => window.location.reload());
};

// OOBE password setup: the MiraiAccount bootstrap callback redirects here
// with sso_password_setup=1 right after provisioning the super
// administrator — this is the one moment the credential policy expects the
// super administrator to set a password (rescue-login credential).
const route = useRoute();
const oobePassword = ref("");
const oobePasswordLoading = ref(false);
const { execute: executeOobePassword } = updatePassword();
const showOobePassword = ref(false);

onMounted(async () => {
  await updatePanelStatus();
  if (route.query.sso_password_setup === "1") {
    showOobePassword.value = true;
    // The callback runs after the super admin already exists, so the
    // install-state gate would otherwise show step 1 as "already
    // installed". The OOBE password card IS the remaining install work.
    step.value = 3;
  }
});

const submitOobePassword = async () => {
  if (oobePassword.value.length < 9 || oobePassword.value.length > 36) {
    reportErrorMsg(t("TXT_CODE_login_setpassword_invalid"));
    return;
  }
  try {
    oobePasswordLoading.value = true;
    await executeOobePassword({ data: { passWord: oobePassword.value } });
    oobePassword.value = "";
    showOobePassword.value = false;
    message.success(t("TXT_CODE_login_setpassword_done"));
    step.value = 3;
  } catch (err: any) {
    reportErrorMsg(err?.message ?? err);
  } finally {
    oobePasswordLoading.value = false;
  }
};
</script>

<template>
  <a-row :gutter="[24, 24]">
    <a-col v-for="i in skeletons" :key="i.span + i.rows" :span="i.span">
      <CardPanel :full-height="false">
        <template #body>
          <a-skeleton :paragraph="{ rows: i.rows }" />
        </template>
      </CardPanel>
    </a-col>
  </a-row>
  <div v-if="step === 0" class="install-page-container">
    <CardPanel :full-height="false" class="install-panel language-select-panel">
      <template #body>
        <a-typography style="text-align: center; margin-bottom: 40px">
          <a-typography-title :level="2" style="margin-bottom: 8px"> Language </a-typography-title>
          <a-typography-text type="secondary"> Choose your preferred language </a-typography-text>
        </a-typography>

        <div class="language-grid">
          <div
            v-for="lang in SUPPORTED_LANGS"
            :key="lang.value"
            class="language-card"
            :class="{ 'language-card-active': formData.language === lang.value }"
            @click="
              () => {
                formData.language = lang.value;
                setLang(formData.language);
              }
            "
          >
            <div class="language-card-inner language-label">
              {{ lang.label }}
            </div>
          </div>
        </div>

        <div class="text-center mt-35 mb-5">
          <a-button
            type="primary"
            size="large"
            style="min-width: 160px; height: 48px; font-size: 16px"
            @click="
              () => {
                setLang(formData.language);
                step++;
              }
            "
          >
            {{ t("TXT_CODE_5e9022f8") }}
            <ArrowRightOutlined />
          </a-button>
        </div>
      </template>
    </CardPanel>
  </div>
  <div v-if="step === 1" class="install-page-container" style="text-align: center">
    <CardPanel :full-height="false" class="install-panel">
      <template #body>
        <a-typography>
          <a-typography-title :level="3">
            {{ t("TXT_CODE_00000001") }}
          </a-typography-title>
        </a-typography>
        <a-button
          v-if="appState.isInstall"
          disabled
          class="mt-45 mb-45"
          type="primary"
          size="large"
        >
          {{ t("TXT_CODE_3371000d") }}
        </a-button>
        <a-button
          v-else
          class="mt-45 mb-45"
          type="primary"
          size="large"
          style="min-width: 160px; height: 48px; font-size: 16px"
          @click="step = 2"
        >
          {{ t("TXT_CODE_351aaf7") }}
        </a-button>
      </template>
    </CardPanel>
  </div>
  <div v-if="step === 2" class="install-page-container">
    <CardPanel :full-height="false" class="install-panel">
      <template #body>
        <a-typography>
          <a-typography-title :level="3">
            {{ t("TXT_CODE_f880b5ad") }}
          </a-typography-title>
          <a-typography-paragraph>
            <a-typography-text>
              {{ t("TXT_CODE_3a056dc8") }}
            </a-typography-text>
          </a-typography-paragraph>
        </a-typography>

        <a-tabs v-model:activeKey="adminMode" centered>
          <a-tab-pane key="mirai" :tab="t('TXT_CODE_install_via_mirai_account')">
            <a-form
              ref="miraiFormRef"
              :model="miraiForm"
              :label-col="{ span: 6 }"
              autocomplete="off"
            >
              <a-form-item :label="t('TXT_CODE_sso_client_id')">
                <a-input
                  v-model:value="miraiForm.clientId"
                  autocomplete="off"
                  :placeholder="t('TXT_CODE_sso_client_id')"
                />
              </a-form-item>
              <a-form-item :label="t('TXT_CODE_sso_client_secret')">
                <a-input-password
                  v-model:value="miraiForm.clientSecret"
                  autocomplete="new-password"
                  :placeholder="t('TXT_CODE_sso_client_secret')"
                />
              </a-form-item>
              <a-typography-paragraph type="secondary">
                {{ t("TXT_CODE_install_mirai_desc") }}
              </a-typography-paragraph>
              <a-form-item :wrapper-col="{ span: 16 }">
                <a-button
                  :loading="miraiLoading"
                  type="primary"
                  style="min-width: 160px"
                  @click="createSuperViaMirai"
                >
                  {{ t("TXT_CODE_install_mirai_authorize") }}
                  <ArrowRightOutlined />
                </a-button>
              </a-form-item>
            </a-form>
          </a-tab-pane>

          <a-tab-pane key="local" :tab="t('TXT_CODE_install_local_admin')">
            <a-form ref="formRef" :model="formData" :label-col="{ span: 4 }" autocomplete="off">
              <a-form-item
                name="username"
                :rules="[{ required: true, message: t('TXT_CODE_2695488c') }]"
              >
                <a-input
                  v-model:value="formData.username"
                  autocomplete="off"
                  :placeholder="t('TXT_CODE_eb9fcdad')"
                />
              </a-form-item>

              <a-form-item
                name="password"
                :rules="[
                  {
                    required: true,
                    pattern: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{9,36}$/,
                    message: t('TXT_CODE_ad533c70')
                  }
                ]"
              >
                <a-input-password
                  v-model:value="formData.password"
                  autocomplete="new-password"
                  :placeholder="t('TXT_CODE_551b0348')"
                />
              </a-form-item>

              <a-form-item :wrapper-col="{ span: 16 }">
                <a-button :loading="installLoading" type="primary" @click="createUser">
                  {{ t("TXT_CODE_11d5caea") }}
                </a-button>
              </a-form-item>
            </a-form>
          </a-tab-pane>
        </a-tabs>
      </template>
    </CardPanel>
  </div>
  <div v-if="step === 3" class="install-page-container" style="text-align: center">
    <CardPanel :full-height="false" class="install-panel">
      <template #body>
        <div v-if="showOobePassword" style="text-align: left">
          <a-typography>
            <a-typography-title :level="3">
              {{ t("TXT_CODE_login_setpassword_title") }}
            </a-typography-title>
            <a-typography-paragraph>
              <a-typography-text type="secondary">
                {{ t("TXT_CODE_install_oobe_password_desc") }}
              </a-typography-text>
            </a-typography-paragraph>
          </a-typography>
          <a-input-password
            v-model:value="oobePassword"
            size="large"
            autocomplete="new-password"
            :placeholder="t('TXT_CODE_551b0348')"
            @press-enter="submitOobePassword"
          />
          <a-button
            :loading="oobePasswordLoading"
            type="primary"
            size="large"
            block
            class="mt-20"
            @click="submitOobePassword"
          >
            {{ t("TXT_CODE_351aaf7") }}
          </a-button>
        </div>
        <a-result
          v-else
          class="p-10"
          status="success"
          :title="t('TXT_CODE_97be50a8')"
          :sub-title="t('TXT_CODE_5a455c84')"
        >
          <template #extra>
            <a-button key="console" type="primary" @click="toOverview">
              {{ t("TXT_CODE_637d8b7c") }}
            </a-button>
          </template>
        </a-result>
      </template>
    </CardPanel>
  </div>
</template>

<style lang="scss" scoped>
.install-page-container {
  position: fixed;
  left: 0px;
  right: 0px;
  bottom: 0px;
  top: 0px;
  background-color: #29292957;
  display: flex;
  justify-content: center;
  align-items: center;
  backdrop-filter: saturate(120%) blur(10px);
  z-index: 200;
  transition: all 0.8s;

  .install-panel {
    transition: all 0.6s;
    max-width: 480px;
    width: 100%;
    background-color: var(--login-panel-bg);
    backdrop-filter: saturate(120%) blur(12px);
    padding: 40px;
    max-height: 100%;
  }

  .language-select-panel {
    max-width: 640px;
  }

  :deep(.card-panel-content) {
    overflow: auto !important;
  }
}

.language-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px;
  padding: 0 20px;

  @media (max-width: 576px) {
    grid-template-columns: 1fr;
    padding: 0 10px;
  }
}

.language-card {
  display: flex;
  justify-content: center;
  align-items: center;
  position: relative;
  padding: 16px 10px;
  border-radius: 6px;
  border: 1px solid var(--color-gray-3);
  background: var(--color-gray-4);
  cursor: pointer;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  user-select: none;
  overflow: hidden;

  &::before {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: linear-gradient(135deg, rgba(24, 144, 255, 0.1) 0%, rgba(24, 144, 255, 0.05) 100%);
    opacity: 0;
    transition: opacity 0.3s ease;
  }

  &:hover {
    border-color: var(--color-gray-4);

    &::before {
      opacity: 0.5;
    }
  }
}

.language-card-active {
  border-color: #1890ff !important;
  background: linear-gradient(135deg, rgba(24, 144, 255, 0.15) 0%, rgba(24, 144, 255, 0.08) 100%);

  &::before {
    opacity: 1 !important;
  }

  .language-check {
    background: #1890ff;
    border-color: #1890ff;
  }

  .check-icon {
    opacity: 1;
    transform: scale(1);
  }

  .language-label {
    text-align: center;
    color: #1890ff;
  }
}

.language-card-inner {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 12px;
}

.language-check {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 0px solid var(--color-gray-4);
  background-color: var(--color-gray-1);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: all 0.3s ease;
}

.check-icon {
  color: white;
  font-size: 12px;
  font-weight: bold;
  opacity: 0;
  transform: scale(0);
  transition: all 0.3s cubic-bezier(0.68, -0.55, 0.265, 1.55);
}

.language-label {
  font-size: 15px;
  font-weight: 500;
  color: var(--color-text-1);
  transition: all 0.3s ease;
}

.final-btn {
  padding: 10px 12px;
  border: 1px solid var(--color-gray-2);
  background-color: var(--color-gray-2);

  cursor: pointer;
  user-select: none;
  transition: all 0.4s;
  border-radius: 6px;

  &:hover {
    border: 1px solid var(--color-gray-8);
    box-shadow: 0 2px 4px 0 rgba(0, 0, 0, 0.16);
  }
}

@keyframes scaleAnimation {
  0% {
    transform: scale(1);
  }
  20% {
    transform: scale(0.9);
    opacity: 1;
  }
  100% {
    transform: scale(1.6);
    opacity: 0;
  }
}
</style>
