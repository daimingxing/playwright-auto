<script setup lang="ts">
import TerminalConsole from '../../themes/terminal/TerminalConsole.vue';
import AccretionDisk from '../../themes/gravity/AccretionDisk.vue';
import { activeTheme } from '../../themes';
import EmptyArt from "../../components/EmptyArt.vue";
import ProjectStamp from '../../components/ProjectStamp.vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { ArrowDown, Right, Delete, Download, Link, Monitor, Plus, Setting } from '@element-plus/icons-vue';
import { computed, onMounted, reactive, ref, triggerRef } from 'vue';
import { useRouter } from 'vue-router';
import type { EnvMeta, ProjectMeta } from '../../../../shared/types';
import {
  addProjectEnv,
  createProject,
  deleteProject,
  deleteProjectEnv,
  exportProject,
  listProjects,
  updateProjectEnv
} from '../../api/projects';
import { getDefaultEnv, getProjectEnv, isDefaultEnv, setProjectEnv } from '../../state/project-env';
import { getErrorMessage } from '../../utils/error';

const router = useRouter();
const loading = ref(false);
const dialogOpen = ref(false);
const envDialogOpen = ref(false);
const projects = ref<ProjectMeta[]>([]);
const envCount = computed(() => projects.value.reduce((total, project) => total + project.envs.length, 0));
const activeProject = ref<ProjectMeta | null>(null);
const envMode = ref<'create' | 'edit'>('create');
const envForm = reactive({
  name: '',
  key: '',
  baseUrl: ''
});
const form = reactive({
  name: '',
  key: '',
  envName: '',
  baseUrl: ''
});

/**
 * 加载项目列表。
 */
async function loadProjects() {
  loading.value = true;
  try {
    projects.value = await listProjects();
  } finally {
    loading.value = false;
  }
}

/**
 * 归一化路径标识输入。
 */
function normalizeKey(value: string) {
  return value.trim().toLowerCase();
}

/**
 * 提交新建项目表单。
 */
async function submitProject() {
  try {
    const item = await createProject({
      name: form.name,
      key: normalizeKey(form.key),
      envName: form.envName,
      baseUrl: form.baseUrl
    });
    dialogOpen.value = false;
    await loadProjects();
    await router.push(`/projects/${item.key}`);
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 读取卡片当前选中的环境。
 */
function getSelectedEnv(project: ProjectMeta) {
  return getProjectEnv(project);
}

/**
 * 判断项目是否有多个可切换环境。
 */
function hasMultipleEnvs(project: ProjectMeta) {
  return project.envs.length > 1;
}

/**
 * 切换项目卡片当前展示的环境。
 */
function selectEnv(project: ProjectMeta, envKey: string) {
  setProjectEnv(project.key, envKey);
  // 环境选择保存在 localStorage，主动刷新卡片，让名称与 URL 同步更新。
  triggerRef(projects);
}

/**
 * 打开环境配置弹窗。
 */
function openEnvDialog(project: ProjectMeta) {
  activeProject.value = project;
  envDialogOpen.value = true;
  resetEnvForm();
}

/**
 * 重置环境表单为新增状态。
 */
function resetEnvForm() {
  envMode.value = 'create';
  envForm.name = '';
  envForm.key = '';
  envForm.baseUrl = '';
}

/**
 * 填充环境表单为编辑状态。
 */
function editEnv(env: EnvMeta) {
  envMode.value = 'edit';
  envForm.name = env.name;
  envForm.key = env.key;
  envForm.baseUrl = env.baseUrl;
}

/**
 * 提交新增或编辑环境。
 */
async function submitEnv() {
  if (!activeProject.value) {
    return;
  }

  const isCreate = envMode.value === 'create';

  try {
    if (isCreate) {
      await addProjectEnv(activeProject.value.key, {
        name: envForm.name,
        key: envForm.key,
        baseUrl: envForm.baseUrl
      });
    } else {
      await updateProjectEnv(activeProject.value.key, envForm.key, {
        name: envForm.name,
        baseUrl: envForm.baseUrl
      });
    }

    await refreshActiveProject();
    resetEnvForm();
    ElMessage.success(isCreate ? '环境已新增' : '环境已更新');
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 删除当前项目环境。
 */
async function removeEnv(env: EnvMeta) {
  if (!activeProject.value) {
    return;
  }

  const confirmed = await ElMessageBox.confirm(`确认删除环境「${env.name}」吗？`, '删除环境', {
    confirmButtonText: '删除',
    cancelButtonText: '取消',
    type: 'warning'
  }).catch(() => false);

  if (!confirmed) {
    return;
  }

  try {
    await deleteProjectEnv(activeProject.value.key, env.key);
    await refreshActiveProject();
    resetEnvForm();
    ElMessage.success('环境已删除');
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 导出项目压缩包。
 */
async function exportItem(project: ProjectMeta) {
  const confirmed = await ElMessageBox.confirm(
    `确认导出项目「${project.name}」吗？导出包不包含登录态文件，迁移后需要重新登录。`,
    '导出项目',
    {
      confirmButtonText: '导出',
      cancelButtonText: '取消',
      type: 'warning'
    }
  ).catch(() => false);

  if (!confirmed) {
    return;
  }

  try {
    await exportProject(project.key);
    ElMessage.success('已开始下载项目');
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 二次确认后彻底删除项目。
 */
async function removeProject(project: ProjectMeta) {
  const firstConfirmed = await ElMessageBox.confirm(
    `确认彻底删除项目「${project.name}」吗？这会删除所有用例、历史报告、回收站和失败解析。需要备份请先导出项目。`,
    '彻底删除项目',
    {
      confirmButtonText: '继续',
      cancelButtonText: '取消',
      type: 'warning'
    }
  ).catch(() => false);

  if (!firstConfirmed) {
    return;
  }

  const value = await ElMessageBox.prompt(`请输入项目标识「${project.key}」确认删除。`, '再次确认', {
    confirmButtonText: '彻底删除',
    cancelButtonText: '取消',
    inputPattern: new RegExp(`^${project.key}$`),
    inputErrorMessage: '项目标识不一致',
    type: 'error',
    distinguishCancelAndClose: true
  }).catch(() => false);

  if (!value) {
    return;
  }

  try {
    await deleteProject(project.key);
    await loadProjects();
    ElMessage.success('项目已彻底删除');
  } catch (error) {
    ElMessage.error(getErrorMessage(error));
  }
}

/**
 * 刷新弹窗中的当前项目配置。
 */
async function refreshActiveProject() {
  const key = activeProject.value?.key;

  await loadProjects();

  if (key) {
    activeProject.value = projects.value.find((project) => project.key === key) ?? null;
  }
}

onMounted(loadProjects);
</script>

<template>
  <section class="page project-workspace">
    <div v-if="activeTheme.id === 'luna'" class="luna-backdrop" aria-hidden="true"></div>
    <header v-if="activeTheme.id !== 'luna'" class="banner">
      <AccretionDisk v-if="activeTheme.id === 'gravity'" class="illustration" :src="activeTheme.banner" />
      <img v-else-if="activeTheme.id !== 'terminal'" class="illustration" :src="activeTheme.banner" alt="" />
      <div class="eyebrow">AUTOMATION WORKSPACE</div>
      <h2>测试工作台</h2>
      <div class="metrics">
        <span><b>{{ projects.length }}</b> 测试项目</span>
        <span><b>{{ envCount }}</b> 运行环境</span>
      </div>
      <TerminalConsole v-if="activeTheme.id === 'terminal'" :projects="projects.length" :environments="envCount" />
    </header>
    <div class="projects-heading">
      <h3>全部项目</h3>
      <el-button class="accent-action" :icon="Plus" type="primary" size="large" @click="dialogOpen = true">新建项目</el-button>
    </div>

    <div class="content">
      <EmptyArt v-if="!loading && projects.length === 0" kind="projects" label="暂无测试项目" />

      <div v-else class="grid" :class="{ 'retro-grid': activeTheme.id === 'terminal', 'obsidian-grid': activeTheme.id === 'obsidian' }">
        <el-card v-for="(project, index) in projects" :key="project.key" class="project-card" shadow="never">
          <div v-if="activeTheme.id === 'terminal'" class="retro-terminal-head" aria-hidden="true">[{{ String(index + 1).padStart(2, '0') }}]</div>
          <div v-if="activeTheme.id === 'obsidian'" class="obsidian-index">{{ String(index + 1).padStart(2, '0') }}</div>
          <div class="project-head">
            <ProjectStamp :project-key="project.key" />
            <div>
              <h3>{{ project.name }}</h3>
              <p>{{ project.key }}</p>
            </div>
            <span class="env-count">{{ project.envs.length }} 个环境</span>
          </div>
          <div class="env-info">
            <el-dropdown
              v-if="hasMultipleEnvs(project)"
              trigger="click"
              @command="(envKey: string) => selectEnv(project, envKey)"
            >
              <button class="env-switch" type="button">
                <el-icon><Monitor /></el-icon>
                <strong>{{ getSelectedEnv(project)?.name }}</strong>
                <el-tag v-if="isDefaultEnv(project, getSelectedEnv(project))" size="small" type="info" effect="light">
                  默认
                </el-tag>
                <el-icon class="env-arrow"><ArrowDown /></el-icon>
              </button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-for="env in project.envs" :key="env.key" :command="env.key">
                    <div class="env-option">
                      <span>{{ env.name }}</span>
                      <el-tag v-if="isDefaultEnv(project, env)" size="small" type="info" effect="light">默认</el-tag>
                    </div>
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
            <div v-else class="env-static">
              <el-icon><Monitor /></el-icon>
              <strong>{{ getSelectedEnv(project)?.name }}</strong>
              <el-tag v-if="isDefaultEnv(project, getSelectedEnv(project))" size="small" type="info" effect="light">
                默认
              </el-tag>
            </div>
            <div class="url-panel">
              <el-icon><Link /></el-icon>
              <p>{{ getSelectedEnv(project)?.baseUrl }}</p>
            </div>
          </div>
          <div class="card-actions">
            <el-button type="primary" :plain="activeTheme.plainEntry" @click="router.push(`/projects/${project.key}`)">
              进入项目 <el-icon class="el-icon--right"><Right /></el-icon>
            </el-button>
            <el-button text :icon="Setting" @click="openEnvDialog(project)">环境配置</el-button>
            <el-button text :icon="Download" @click="exportItem(project)">导出项目</el-button>
            <el-button
              class="delete-project"
              text
              :icon="Delete"
              title="删除项目"
              aria-label="删除项目"
              @click="removeProject(project)"
            />
          </div>
        </el-card>
      </div>
    </div>

    <el-dialog v-model="dialogOpen" title="新建测试项目" width="520px">
      <el-form label-width="90px">
        <el-form-item label="项目名称">
          <el-input v-model="form.name" placeholder="管理系统" />
        </el-form-item>
        <el-form-item label="项目标识">
          <el-input v-model="form.key" placeholder="例如：imms" />
        </el-form-item>
        <el-form-item label="环境名称">
          <el-input v-model="form.envName" placeholder="不填则使用：默认环境" />
        </el-form-item>
        <el-form-item label="环境 URL">
          <el-input v-model="form.baseUrl" placeholder="https://test.example.com" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogOpen = false">取消</el-button>
        <el-button type="primary" @click="submitProject">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="envDialogOpen" title="环境配置" width="760px" @closed="resetEnvForm">
      <div v-if="activeProject" class="env-layout">
        <el-table :data="activeProject.envs" border stripe>
          <el-table-column label="环境" min-width="170">
            <template #default="{ row }">
              <div class="env-name">
                <strong>{{ row.name }}</strong>
                <span>{{ row.key }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="baseUrl" label="URL" min-width="240" />
          <el-table-column label="操作" width="150">
            <template #default="{ row }">
              <el-button size="small" @click="editEnv(row)">编辑</el-button>
              <el-button
                size="small"
                type="danger"
                :disabled="row.key === 'default'"
                @click="removeEnv(row)"
              >
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>

        <el-form class="env-form" label-width="90px">
          <h3>{{ envMode === 'create' ? '新增环境' : '编辑环境' }}</h3>
          <el-form-item label="环境名称">
            <el-input v-model="envForm.name" placeholder="例如：预发环境" />
          </el-form-item>
          <el-form-item label="环境标识">
            <el-input v-model="envForm.key" :disabled="envMode === 'edit'" placeholder="例如：pre" />
          </el-form-item>
          <el-form-item label="环境 URL">
            <el-input v-model="envForm.baseUrl" placeholder="https://pre.example.com" />
          </el-form-item>
          <div class="env-actions">
            <el-button @click="resetEnvForm">清空</el-button>
            <el-button type="primary" @click="submitEnv">{{ envMode === 'create' ? '新增' : '保存' }}</el-button>
          </div>
        </el-form>
      </div>
    </el-dialog>
  </section>
</template>

<style scoped>
.page {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  overflow: hidden;
  padding: 24px var(--gutter) 0;
}

.banner {
  flex: none;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  padding: clamp(22px, 2.2vw, 38px) 3%;
  border: 1px solid var(--banner-border);
  border-radius: 9px;
  background: var(--banner-bg);
}

[data-theme="precision"] .banner::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -2;
  background-image: linear-gradient(#5195b019 1px, transparent 1px),
    linear-gradient(90deg, #5195b019 1px, transparent 1px);
  background-size: 24px 24px;
  mask-image: linear-gradient(90deg, transparent 5%, black 74%);
}

.illustration {
  position: absolute;
  z-index: -1;
  height: 100%;
  right: 2%;
  top: 0;
  max-width: 68%;
  object-fit: contain;
}

.eyebrow {
  display: flex;
  align-items: center;
  gap: 9px;
  color: var(--el-color-primary);
  font: 600 12px/1.4 Consolas, monospace;
  letter-spacing: 1.8px;
}

.eyebrow::before {
  content: "";
  width: 23px;
  height: 10px;
  background: repeating-linear-gradient(115deg, var(--accent) 0 4px, transparent 4px 7px);
}

.banner h2 {
  font-size: clamp(30px, 2.5vw, 40px);
  margin: 6px 0 18px;
  color: var(--ink);
  letter-spacing: .02em;
}

.metrics, .metrics span {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--el-text-color-regular);
}

.metrics span + span {
  border-left: 1px solid var(--el-border-color);
  margin-left: 14px;
  padding-left: 24px;
}

.metrics b {
  color: var(--el-color-primary);
  font: 600 24px/1 Consolas, monospace;
}

.projects-heading, .projects-heading h3, .project-head,
.env-switch, .env-static, .url-panel, .card-actions, .env-option {
  display: flex;
  align-items: center;
  gap: 10px;
}

.projects-heading {
  flex: none;
  margin-block: 26px 16px;
  justify-content: space-between;
}

.projects-heading h3, .project-head h3 {
  font-size: 18px;
  margin: 0;
  overflow-wrap: anywhere;
}

.env-count {
  color: var(--el-text-color-regular);
  font-size: 13px;
  font-weight: 500;
  border-radius: 4px;
  padding: 3px 10px;
  white-space: nowrap;
}

.projects-heading h3 {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
}

[data-theme="precision"] .projects-heading h3::before {
  content: "";
  width: 15px;
  height: 15px;
  background: conic-gradient(var(--el-color-primary) 75%, #65d8cf 0);
  mask: linear-gradient(90deg, black 6px, transparent 6px 9px, black 9px),
    linear-gradient(black 6px, transparent 6px 9px, black 9px);
  mask-composite: intersect;
}

.projects-heading h3::after {
  content: "";
  height: 1px;
  background: var(--el-border-color);
  flex: 1;
  margin-inline: 10px;
}

.content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 2px 40px 0;
  scrollbar-gutter: stable;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr));
  gap: 18px;
}

.project-card {
  border-radius: 6px;
  transition: box-shadow .2s, border-color .2s;
}

.project-card:hover {
  border-color: var(--el-color-primary-light-7);
  box-shadow: 0 6px 22px #121e2612;
}

.project-card :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  padding: 20px 18px 10px;
  box-sizing: border-box;
  height: 100%;
}

.project-head {
  gap: 14px;
}

.project-head p {
  font: 14px/1.4 Consolas, monospace;
  margin: 3px 0 0;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}

.env-count {
  margin-left: auto;
  background: var(--el-fill-color-light);
}

.env-info {
  border-block: 1px solid var(--el-border-color-lighter);
  padding: 14px 0;
  margin: 16px 0 10px;
  flex: 1;
}

.env-switch, .env-static {
  border: 0;
  font: inherit;
  padding: 0;
  background: none;
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
  text-align: left;
}

.env-switch {
  cursor: pointer;
}

.env-switch:hover {
  color: var(--el-color-primary);
}

.env-option {
  min-width: 140px;
}

.url-panel {
  margin-top: 9px;
  color: var(--el-text-color-regular);
}

.url-panel p {
  margin: 0;
  overflow-wrap: anywhere;
  font-size: 13px;
  line-height: 1.5;
}

.env-info :deep(.el-icon) {
  color: var(--el-text-color-secondary);
  font-size: 16px;
}

.card-actions {
  flex-wrap: wrap;
  gap: 4px;
  margin-right: -7px;
}

.card-actions :deep(.el-button) {
  margin: 0;
  padding-inline: 7px;
  height: 36px;
}

.card-actions :deep(.el-button--primary) {
  margin-right: auto;

  padding-inline: 10px;
  height: 32px;
}

[data-theme="precision"] .card-actions :deep(.el-button--primary.is-plain) {
  --el-button-bg-color: #e8f8f8;
  --el-button-border-color: #c2e8ea;
}

.card-actions :deep(.delete-project) {
  color: var(--el-text-color-secondary);
  font-size: 16px;
}

.card-actions :deep(.delete-project:hover) {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

[data-theme="ink"] .illustration {
  right: 0;
  max-width: 74%;
  object-fit: cover;
  object-position: 63% center;
  mask-image: linear-gradient(90deg, transparent, black 18%);
}

[data-theme="ink"] .banner h2::after {
  content: ".";
  color: var(--accent);
  font-family: Arial, sans-serif;
}

[data-theme="ink"] .env-info {
  border: none;
  border-radius: 10px;
  padding-inline: 16px;
  background: var(--el-fill-color-light);
}

[data-theme="ink"] .project-card {
  border-radius: 10px;
}

@media (max-width: 920px) {
  .banner .illustration {
    max-width: 53%;
    object-fit: cover;
    object-position: 62% center;
  }
}

@media (max-width: 660px) {
  .banner {
    padding: 22px;
  }

  .illustration {
    display: none;
  }

  .project-card :deep(.el-card__body) {
    padding: 16px 14px 10px;
  }

  .card-actions :deep(.el-button) {
    font-size: 12px;
    padding-inline: 5px;
  }
}

.env-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
}

.env-name {
  display: grid;
  gap: 4px;
}

.env-name span {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.env-form {
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 16px;
}

.env-form h3 {
  font-size: 16px;
  margin: 0 0 14px;
}

.env-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
