<script setup lang="ts">
import BetweenMenus from "@/components/BetweenMenus.vue";
import CardPanel from "@/components/CardPanel.vue";
import { PERMISSION_MAP, PERMISSION_POINTS_MAP } from "@/config/const";
import { useAppRouters } from "@/hooks/useAppRouters";
import { t } from "@/lang/i18n";
import {
  addUser as addUserApi,
  assignUserNodes,
  deleteUser as deleteUserApi,
  editUserInfo,
  getUserInfo,
  remoteNodeList
} from "@/services/apis";
import { useAppStateStore } from "@/stores/useAppStateStore";
import { reportErrorMsg } from "@/tools/validator";
import type { LayoutCard } from "@/types/index";
import type { BaseUserInfo, EditUserInfo } from "@/types/user";
import type { NodeStatus } from "@/types/index";
import { DownOutlined, SearchOutlined, UserOutlined } from "@ant-design/icons-vue";
import { message, Modal, type FormInstance } from "ant-design-vue";
import type { Key } from "ant-design-vue/es/_util/type";
import type { Rule } from "ant-design-vue/es/form";
import _, { throttle } from "lodash";
import { computed, onMounted, ref } from "vue";
import { useScreen } from "../hooks/useScreen";
import { arrayFilter } from "../tools/array";
import { PASSWORD_REGEX } from "../tools/validator";
import type { AntColumnsType, AntTableCell } from "../types/ant";

defineProps<{
  card: LayoutCard;
}>();

interface dataType {
  total: number;
  pageSize: number;
  page: number;
  maxPage: number;
  data: BaseUserInfo[];
}

const { execute, isLoading: getUserInfoLoading } = getUserInfo();
const { toPage } = useAppRouters();
const { isPhone } = useScreen();
const { state: appState } = useAppStateStore();

const operationForm = ref({
  name: "",
  currentPage: 1,
  pageSize: 20
});

const columns = computed(() => {
  return arrayFilter<AntColumnsType>([
    {
      align: "center",
      title: "UUID",
      dataIndex: "uuid",
      key: "uuid",
      condition: () => !isPhone.value
    },
    {
      align: "center",
      title: t("TXT_CODE_eb9fcdad"),
      dataIndex: "userName",
      key: "userName",
      minWidth: 200
    },
    {
      align: "center",
      title: t("TXT_CODE_reserved_tag"),
      dataIndex: "reserved",
      key: "reserved",
      minWidth: 110,
      condition: () => !isPhone.value
    },
    {
      align: "center",
      title: t("TXT_CODE_511aea70"),
      dataIndex: "permission",
      key: "permission",
      minWidth: 200,
      customRender: (e: { text: string }) => {
        // Level 100 rows (the unique bootstrapped super administrator) still
        // need a display label even though the editor offers no such option.
        if (e.text === "100") return t("TXT_CODE_permission_super_admin");
        return PERMISSION_MAP[e.text] || e.text;
      }
    },
    {
      align: "center",
      title: t("TXT_CODE_d7ee9ba"),
      dataIndex: "loginTime",
      key: "loginTime",
      minWidth: 200,
      condition: () => !isPhone.value
    },
    {
      align: "center",
      title: t("TXT_CODE_c5c56801"),
      dataIndex: "registerTime",
      key: "registerTime",
      minWidth: 200,
      condition: () => !isPhone.value
    },
    {
      align: "center",
      title: t("TXT_CODE_SSO_BOUND_STATUS"),
      dataIndex: "ssoBound",
      key: "ssoBound",
      minWidth: 100,
      condition: () => !isPhone.value && !!appState.settings?.ssoEnabled
    },
    {
      align: "center",
      title: t("TXT_CODE_fe731dfc"),
      key: "action",
      minWidth: 200
    }
  ]);
});

const total = ref(0);
const data = ref<dataType>();
const dataSource = computed(() => data?.value?.data);
const selectedUsers = ref<string[]>([]);
const currentRole = ref("");

const handleToUserResources = (user: BaseUserInfo) => {
  toPage({
    path: "/users/resources",
    query: {
      uuid: user.uuid
    }
  });
};

const handleTableChange = (e: { current: number; pageSize: number }) => {
  operationForm.value.currentPage = e.current;
  operationForm.value.pageSize = e.pageSize;
  fetchData();
};

const fetchData = async () => {
  if (operationForm.value.currentPage < 1) {
    operationForm.value.currentPage = 1;
  }
  data.value?.pageSize && (data.value.pageSize = 0);
  const res = await execute({
    params: {
      userName: operationForm.value.name,
      page: operationForm.value.currentPage,
      page_size: operationForm.value.pageSize,
      role: currentRole.value
    }
  });
  data.value = res.value;
  total.value = res.value?.total ?? 0;
};

const reload = throttle(() => {
  fetchData();
}, 600);

const deleteUser = async (userList: string[]) => {
  try {
    const { execute } = deleteUserApi();
    await execute({
      data: userList
    });
    message.success(t("TXT_CODE_28190dbc"));
    await fetchData();
  } catch (error: any) {
    reportErrorMsg(error.message);
  }
};

const handleDeleteUser = async (user: BaseUserInfo) => {
  await deleteUser([user.uuid]);
};

// Mirror of the backend DELETE /auth guards (manage_user_router.ts): a
// caller cannot delete their own account, any super administrator, or the
// last administrator — render the entry only when the request could pass,
// per the conditional-gating-over-disabled-display doctrine.
const adminCount = () =>
  (dataSource.value ?? []).filter(
    (u) => Number(u.permission) >= 10 || u.permissionPoints?.includes("*") === true
  ).length;
const isSelfDelete = (user: BaseUserInfo) => user.uuid === appState.userInfo?.uuid;
const isSuperAdminRow = (user: BaseUserInfo) =>
  Number(user.permission) >= 100 || user.permissionPoints?.includes("*") === true;

// Backend guard (PUT /auth/nodes and PUT /auth): a super administrator cannot
// assign nodes or instances to their own account — implicit full access makes
// the explicit assignment redundant and weakens the audit chain. Hide the
// entries instead of letting the request fail.
const isSelfSuperRow = (user: BaseUserInfo) => isSelfDelete(user) && isSuperAdminRow(user);

const canDeleteUser = (user: BaseUserInfo) => {
  if (isSelfDelete(user) || isSuperAdminRow(user)) return false;
  return adminCount() > 1;
};

const canBatchDelete = () => {
  const list = selectedUsers.value
    .map((uuid) => (dataSource.value ?? []).find((u) => u.uuid === uuid))
    .filter((u): u is BaseUserInfo => !!u);
  if (list.length === 0) return true;
  if (list.some((u) => isSelfDelete(u) || isSuperAdminRow(u))) return false;
  const deletingAdmins = list.filter(
    (u) => Number(u.permission) >= 10 || u.permissionPoints?.includes("*") === true
  ).length;
  return adminCount() - deletingAdmins > 0;
};

const handleBatchDelete = async () => {
  if (selectedUsers.value.length === 0) {
    return message.warn(t("TXT_CODE_d78ad17a"));
  }
  await deleteUser(selectedUsers.value);
};

const showDeleteConfirm = (user: BaseUserInfo) => {
  Modal.confirm({
    title: () => t("TXT_CODE_e99ab99a", { userName: user.userName } as any),
    okType: "danger",
    onOk: () => handleDeleteUser(user),
    maskClosable: true
  });
};

const isAddMode = ref(true);
const userDialog = ref({
  status: false,
  title: t("TXT_CODE_e83ffa03"),
  confirmBtnLoading: false,
  show: () => {
    userDialog.value.status = true;
  },
  resolve: async () => {
    try {
      await formRef.value?.validateFields();
    } catch (err) {
      return;
    }
    try {
      userDialog.value.confirmBtnLoading = true;
      if (isAddMode.value) {
        await addUserApi().execute({
          data: {
            username: formData.value.userName,
            // Reserved placeholders ship passwordless; only a rescue account
            // (reserved off) carries a credential.
            password: (formData.value as any).reserved ? "" : formData.value.passWord!,
            permission: formData.value.permission,
            permissionPoints: (formData.value as any).permissionPoints,
            reserved: (formData.value as any).reserved === true
          }
        });
        message.success(t("TXT_CODE_c855fc29"));
      } else {
        // Mirror of the backend PUT /auth guards (user_overview_router.ts):
        // nobody may edit a super administrator unless they are one, a super
        // administrator cannot change their own privilege level/points, and
        // promotion is refused once a super administrator already exists.
        // Frontend checks here keep the dialog honest; the backend stays the
        // authority.
        const targetIsSuper =
          Number(formData.value.permission) >= 100 ||
          (formData.value as any).permissionPoints?.includes("*") === true;
        const callerIsSuper =
          Number(appState.userInfo?.permission) >= 100 ||
          appState.userInfo?.permissionPoints?.includes("*") === true;
        const touchesPrivilege =
          (formData.value as any).permissionPoints !== undefined ||
          (formData.value.permission !== undefined &&
            Number(formData.value.permission) !==
              Number(appState.userInfo && formData.value.uuid === appState.userInfo.uuid
                ? appState.userInfo.permission
                : formData.value.permission));
        if (targetIsSuper && !callerIsSuper) {
          message.error(t("TXT_CODE_super_admin_protected"));
          userDialog.value.confirmBtnLoading = false;
          return;
        }
        if (
          targetIsSuper &&
          formData.value.uuid === appState.userInfo?.uuid &&
          touchesPrivilege
        ) {
          message.error(t("TXT_CODE_super_admin_self_edit"));
          userDialog.value.confirmBtnLoading = false;
          return;
        }
        if (targetIsSuper && callerIsSuper && formData.value.uuid !== appState.userInfo?.uuid) {
          message.error(t("TXT_CODE_super_admin_unique"));
          userDialog.value.confirmBtnLoading = false;
          return;
        }
        await editUserInfo().execute({
          data: {
            config: formData.value,
            uuid: formData.value.uuid
          }
        });
        message.success(t("TXT_CODE_27efac3b"));
      }
      userDialog.value.status = false;
      formData.value = _.cloneDeep(formDataOrigin);
    } catch (error: any) {
      return reportErrorMsg(error.message);
    } finally {
      fetchData();
      userDialog.value.confirmBtnLoading = false;
    }
  }
});

const formDataOrigin: EditUserInfo = {
  uuid: "",
  userName: "",
  passWord: "",
  loginTime: "",
  registerTime: "",
  instances: [],
  permission: 1,
  apiKey: "",
  isInit: false,
  secret: "",
  open2FA: false,
  ssoSub: "",
  ssoBound: false,
  reserved: false
};

const formRef = ref<FormInstance>();
const formData = ref<EditUserInfo>(_.cloneDeep(formDataOrigin));
const baseRules: Record<string, Rule[]> = {
  userName: [
    { required: true, message: t("TXT_CODE_2695488c") },
    { min: 3, max: 20, message: t("TXT_CODE_3f477ec"), trigger: "blur" }
  ],
  permission: [{ required: true, message: t("TXT_CODE_3bb646e4") }]
};
const addUserRules: Record<string, Rule[]> = {
  ...baseRules,
  passWord: [
    {
      // Reserved placeholders are created passwordless: the MiraiAccount
      // owner sets credentials on first SSO login (activation), and the
      // credential-login policy refuses reserved accounts anyway. Skip the
      // password rule unless this new account keeps a password (rescue).
      validator: async (_rule: Rule, value: string) => {
        if ((formData.value as any).reserved) return;
        if (!PASSWORD_REGEX.test(value)) throw new Error(t("TXT_CODE_6032f5a3"));
      },
      trigger: "blur"
    }
  ]
};
const editUserRules: Record<string, Rule[]> = {
  ...baseRules,
  passWord: [
    {
      required: false
    },
    {
      min: 9,
      max: 36,
      validator: async (_rule: Rule, value: string) => {
        if (value && !PASSWORD_REGEX.test(value)) throw new Error(t("TXT_CODE_6032f5a3"));
      },
      trigger: "blur"
    }
  ]
};

// Add user
const handleAddUser = async () => {
  userDialog.value.title = t("TXT_CODE_e83ffa03");
  formData.value = _.cloneDeep(formDataOrigin);
  // New accounts default to reserved placeholders (occupy the name, no
  // credential input); a rescue account is the explicit exception — the
  // operator switches the toggle off to set a password.
  (formData.value as any).reserved = true;
  isAddMode.value = true;
  userDialog.value.show();
};

// Edit user
const handleEditUser = (user: BaseUserInfo) => {
  userDialog.value.title = t("TXT_CODE_79f9a172");
  formData.value = _.cloneDeep(user);
  isAddMode.value = false;
  userDialog.value.show();
};

// ─── Node grants & permission points (MiraiManager authorization model) ───

const nodeDialog = ref({
  status: false,
  confirmBtnLoading: false,
  targetUuid: "",
  targetName: ""
});
const nodeOptions = ref<Array<{ label: string; value: string }>>([]);
const nodeSelection = ref<string[]>([]);

const openNodeDialog = async (user: BaseUserInfo) => {
  nodeDialog.value.targetUuid = user.uuid;
  nodeDialog.value.targetName = user.userName;
  nodeSelection.value = [...((user as any).allowedNodes ?? [])];
  try {
    const res = await remoteNodeList().execute({ forceRequest: true });
    const list: NodeStatus[] = res?.value ?? [];
    nodeOptions.value = list.map((n) => ({
      label: `${n.remarks || n.uuid}${n.available ? "" : " (offline)"}`,
      value: n.uuid
    }));
  } catch (err: any) {
    reportErrorMsg(err);
    return;
  }
  nodeDialog.value.status = true;
};

const saveNodeAssignment = async () => {
  nodeDialog.value.confirmBtnLoading = true;
  try {
    await assignUserNodes().execute({
      data: {
        uuid: nodeDialog.value.targetUuid,
        nodes: nodeSelection.value
      }
    });
    message.success(t("TXT_CODE_d3de39b4"));
    nodeDialog.value.status = false;
    await fetchData();
  } catch (err: any) {
    reportErrorMsg(err?.message ?? err);
  } finally {
    nodeDialog.value.confirmBtnLoading = false;
  }
};

const search = throttle(async () => {
  operationForm.value.currentPage = 1;
  await fetchData();
}, 600);

onMounted(async () => {
  fetchData();
});
</script>

<template>
  <a-modal
    v-model:open="userDialog.status"
    centered
    :destroy-on-close="true"
    :title="userDialog.title"
    :confirm-loading="userDialog.confirmBtnLoading"
    @ok="userDialog.resolve()"
  >
    <a-form
      ref="formRef"
      :rules="isAddMode ? addUserRules : editUserRules"
      :model="formData"
      layout="vertical"
    >
      <a-form-item required name="permission" :label="t('TXT_CODE_511aea70')">
        <a-typography-paragraph>
          <a-typography-text type="secondary">
            {{ t("TXT_CODE_21b8b71a") }}
          </a-typography-text>
        </a-typography-paragraph>
        <a-select v-model:value="formData.permission">
          <a-select-option v-for="(item, key, i) in PERMISSION_MAP" :key="i" :value="Number(key)">
            {{ item }}
          </a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item name="permissionPoints" :label="t('TXT_CODE_permission_points')">
        <a-typography-paragraph>
          <a-typography-text type="secondary">
            {{ t("TXT_CODE_permission_points_desc") }}
          </a-typography-text>
        </a-typography-paragraph>
        <a-select
          v-model:value="(formData as any).permissionPoints"
          mode="multiple"
          allow-clear
          :placeholder="t('TXT_CODE_permission_points')"
        >
          <a-select-option value="*">{{ t("TXT_CODE_permission_super_admin") }}</a-select-option>
          <a-select-option
            v-for="(label, point) in PERMISSION_POINTS_MAP"
            :key="point"
            :value="point"
          >
            {{ point }} — {{ label }}
          </a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item required name="userName" :label="t('TXT_CODE_eb9fcdad')">
        <a-typography-paragraph>
          <a-typography-text type="secondary">
            {{ t("TXT_CODE_1987587b") }}
          </a-typography-text>
        </a-typography-paragraph>
        <a-input v-model:value="formData.userName" :placeholder="t('TXT_CODE_4ea93630')" />
      </a-form-item>

      <a-form-item name="reserved" :label="t('TXT_CODE_reserved_switch')">
        <a-typography-paragraph>
          <a-typography-text type="secondary">
            {{ t("TXT_CODE_reserved_switch_desc") }}
          </a-typography-text>
        </a-typography-paragraph>
        <a-switch
          v-model:checked="(formData as any).reserved"
          @change="
            (checked: any) => {
              if (isAddMode && checked) formData.passWord = '';
            }
          "
        />
      </a-form-item>

      <a-form-item
        v-if="!isAddMode || !(formData as any).reserved"
        :required="isAddMode"
        name="passWord"
        :label="t('TXT_CODE_551b0348')"
      >
        <a-typography-paragraph>
          <a-typography-text type="secondary">
            {{ !isAddMode ? t("TXT_CODE_af1f921d") : t("TXT_CODE_1f2062c7") }}
          </a-typography-text>
        </a-typography-paragraph>
        <a-input v-model:value="formData.passWord" :placeholder="t('TXT_CODE_4ea93630')" />
      </a-form-item>

      <a-form-item v-if="!isAddMode" label="APIKEY">
        <a-typography-paragraph v-if="!formData.apiKey">
          {{ t("TXT_CODE_6c274bdc") }}
        </a-typography-paragraph>
        <a-input v-else :value="t('TXT_CODE_2f56b56e')" :readonly="true" />
      </a-form-item>
    </a-form>
  </a-modal>

  <a-modal
    v-model:open="nodeDialog.status"
    centered
    :destroy-on-close="true"
    :title="`${t('TXT_CODE_node_grants')} — ${nodeDialog.targetName}`"
    :confirm-loading="nodeDialog.confirmBtnLoading"
    @ok="saveNodeAssignment"
  >
    <a-form layout="vertical">
      <a-form-item :label="t('TXT_CODE_node_grants')">
        <a-typography-paragraph>
          <a-typography-text type="secondary">
            {{ t("TXT_CODE_node_grants_desc") }}
          </a-typography-text>
        </a-typography-paragraph>
        <a-select
          v-model:value="nodeSelection"
          mode="multiple"
          allow-clear
          :options="nodeOptions"
          :placeholder="t('TXT_CODE_node_grants')"
        />
      </a-form-item>
    </a-form>
  </a-modal>

  <div style="height: 100%" class="container">
    <a-row :gutter="[24, 24]" style="height: 100%">
      <a-col :span="24">
        <BetweenMenus>
          <template v-if="!isPhone" #left>
            <a-typography-title class="mb-0" :level="4">
              <UserOutlined />
              {{ card.title }} ({{ total }})
            </a-typography-title>
          </template>
          <template #right>
            <a-button type="default" :loading="getUserInfoLoading" @click="reload">
              {{ t("TXT_CODE_b76d94e0") }}
            </a-button>
            <a-dropdown>
              <template #overlay>
                <a-menu>
                  <a-menu-item key="1" @click="handleAddUser">
                    {{ t("TXT_CODE_e83ffa03") }}
                  </a-menu-item>
                  <a-menu-item v-if="canBatchDelete()" key="2" @click="handleBatchDelete()">
                    {{ t("TXT_CODE_ecbd7449") }}
                  </a-menu-item>
                </a-menu>
              </template>
              <a-button type="primary">
                {{ t("TXT_CODE_f7084f84") }}
                <DownOutlined />
              </a-button>
            </a-dropdown>
          </template>
          <template #center>
            <div class="search-input">
              <a-input-group compact>
                <a-select v-model:value="currentRole" style="width: 100px" @change="search()">
                  <a-select-option value="">
                    {{ t("TXT_CODE_c48f6f64") }}
                  </a-select-option>
                  <a-select-option v-for="(p, i) in PERMISSION_MAP" :key="i" :value="i">
                    {{ p }}
                  </a-select-option>
                </a-select>
                <a-input
                  v-model:value.trim.lazy="operationForm.name"
                  :placeholder="t('TXT_CODE_2471b9c')"
                  allow-clear
                  style="width: calc(100% - 100px)"
                  @change="search()"
                >
                  <template #suffix>
                    <search-outlined />
                  </template>
                </a-input>
              </a-input-group>
            </div>
          </template>
        </BetweenMenus>
      </a-col>
      <a-col :span="24">
        <CardPanel style="height: 100%">
          <template #body>
            <a-spin :spinning="data && data.pageSize == 0">
              <a-table
                :row-selection="{
                  selectedRowKeys: selectedUsers,
                  onChange: (selectedRowKeys: Key[]) => {
                    selectedUsers = selectedRowKeys as string[];
                  }
                }"
                :data-source="dataSource"
                :columns="columns"
                :preserve-selected-row-keys="true"
                :row-key="(record: BaseUserInfo) => record.uuid"
                :pagination="{
                  current: operationForm.currentPage,
                  pageSize: operationForm.pageSize,
                  hideOnSinglePage: false,
                  total: total,
                  showSizeChanger: true
                }"
                @change="
                  handleTableChange({
                    current: $event.current || 0,
                    pageSize: $event.pageSize || 0
                  })
                "
              >
                <template #bodyCell="{ column, record }: AntTableCell">
                  <template v-if="column.key === 'reserved'">
                    <a-tag v-if="record.reserved" color="orange">
                      {{ t("TXT_CODE_reserved_tag") }}
                    </a-tag>
                  </template>
                  <template v-if="column.key === 'ssoBound'">
                    <a-tag v-if="record.ssoBound" color="green">
                      {{ t("TXT_CODE_SSO_BOUND_YES") }}
                    </a-tag>
                    <a-tag v-else>
                      {{ t("TXT_CODE_SSO_BOUND_NO") }}
                    </a-tag>
                  </template>
                  <template v-if="column.key === 'action'">
                    <a-dropdown>
                      <template #overlay>
                        <a-menu>
                          <a-menu-item key="1" @click="handleEditUser(record)">
                            {{ t("TXT_CODE_236f70aa") }}
                          </a-menu-item>
                          <a-menu-item
                            v-if="!isSelfSuperRow(record)"
                            key="2"
                            @click="handleToUserResources(record)"
                          >
                            {{ t("TXT_CODE_4d934e3a") }}
                          </a-menu-item>
                          <a-menu-item
                            v-if="!isSelfSuperRow(record)"
                            key="nodes"
                            @click="openNodeDialog(record)"
                          >
                            {{ t("TXT_CODE_node_grants") }}
                          </a-menu-item>
                          <!-- Unbind entry removed: SSO binding is the unified
                               login identity and may not be detached. -->
                          <a-menu-item
                            v-if="canDeleteUser(record)"
                            key="3"
                            @click="showDeleteConfirm(record)"
                          >
                            {{ t("TXT_CODE_ecbd7449") }}
                          </a-menu-item>
                        </a-menu>
                      </template>
                      <a-button size="large">
                        {{ t("TXT_CODE_fe731dfc") }}
                        <DownOutlined />
                      </a-button>
                    </a-dropdown>
                  </template>
                </template>
              </a-table>
            </a-spin>
          </template>
        </CardPanel>
      </a-col>
    </a-row>
  </div>
</template>

<style lang="scss" scoped>
.search-input {
  transition: all 0.4s;
  text-align: center;
  width: 80%;

  &:hover {
    width: 100%;
  }

  @media (max-width: 992px) {
    width: 100% !important;
  }
}
</style>
