# 图像分辨率偏好与实际尺寸

## 结论

保存 1K、2K 或 4K 后，后续请求会读取该偏好；只有请求提供受支持的比例，或提示词包含该数字比例时，才会换算出 `size`。未指定比例时，档位不参与尺寸换算。显式 `size` 优先，`size: "auto"` 也会阻止偏好换算。

这里的 `size` 是请求意图，实际图片像素应以返回文件的解码结果为准。普通 ChatGPT 图像路径把尺寸加入文本提示；Codex 图像路径把尺寸传给原生图像工具。两条路径都没有在本地把最终图片强制缩放到档位尺寸。

本次证据来自本仓库源码、固定版本的上游源码以及模拟传输测试。没有执行真实上游生图，也没有测量真实返回图片的像素；以下内容不构成某个模型支持全部预设尺寸的承诺。

## 保存、读取和换算

1. 管理界面通过 `POST /local/image-preferences` 保存 `defaultModel`、`defaultImageTier`，通过 GET 读取。`ImagePreferencesStore` 把数据写入临时文件，再替换数据目录内的 `image-preferences.json`。每次 `get()` 重新读文件。比例不保存为默认值。[存储实现](../lib/admin-route.js)
2. JS 把模型首尾空白去掉，把档位去空白并转小写。默认值为 `gpt-image-2` 和 `auto`。静态图请求优先级为：非空 `size` → `resolution` → `imageTier` → 已保存档位 → `auto`。[尺寸换算](../lib/image-options.js)
3. 非自动档位先读 `aspect_ratio` 或 `aspectRatio`，其次识别提示词中的数字比例；“方形”“横屏”“4K高清”等自然语言不等于比例字段。明确传入不支持的比例会报错；提示词中只有不支持的比例则没有派生尺寸。
4. 管理桥接与 Host Service 在调用 Provider 前换算尺寸。Provider 本身只发送已有 `size`，不解析档位或比例。[桥接](../lib/admin-route.js)、[Service](../lib/index.js)、[Provider](../lib/provider.js)
5. 托管 Python ASGI 入口通过 `DSH_IMAGE_PREFERENCES_FILE` 每次读取偏好，为外部 generations、edits（JSON/multipart）与 Responses 请求应用默认值。已有模型、已有非空尺寸优先。[Python 入口](../scripts/dsh_backend_entry.py)

现有换算表保持如下，不按长边长度重新解释各档位：

| 比例 | 1K | 2K | 4K |
| --- | --- | --- | --- |
| 1:1 | 1024x1024 | 2048x2048 | 4096x4096 |
| 16:9 | 1920x1088 | 2560x1440 | 3840x2160 |
| 9:16 | 1088x1920 | 1440x2560 | 2160x3840 |
| 3:2 | 1536x1024 | 2400x1600 | 3600x2400 |
| 2:3 | 1024x1536 | 1600x2400 | 2400x3600 |
| 4:3 | 1365x1024 | 2560x1920 | 3840x2880 |
| 3:4 | 1024x1365 | 1920x2560 | 2880x3840 |

例如，保存 4K 后，仅发送 `prompt: "一只猫"` 不增加 `size`；发送 `prompt: "16:9 的猫"` 会派生 `3840x2160`；加上 `size: "auto"` 时最终请求仍为 `auto`。这些例子描述本地转换，不预测上游输出。

## 模型路由与尺寸消费

核对的上游固定提交为 `92dd80e91543157d36a4ddad60e765c5293760e9`，对应本仓库 `SOURCE_COMMIT`。

| 模型标识 | 最终路径 | 尺寸如何使用 |
| --- | --- | --- |
| `gpt-image-2` | ChatGPT conversation | `build_image_prompt` 添加“输出图片尺寸为 …”文字 |
| `gpt-image-2.6`、`gpt-image-2.6-flare`、`gpt-image-2.6-sunburst` | 本地补丁注册的普通图像会话路径 | 同样使用尺寸文字提示；GIF 选项另外加入提示 |
| `codex-gpt-image-2`、`plus-codex-gpt-image-2`、`team-codex-gpt-image-2`、`pro-codex-gpt-image-2` | `/backend-api/codex/responses` | 写入 `image_generation` 工具的原生 `size` |

证据：

- [上游模型识别与套餐前缀](https://github.com/basketikun/chatgpt2api/blob/92dd80e91543157d36a4ddad60e765c5293760e9/utils/helper.py#L109)：识别 Codex 基础标识及套餐前缀。
- [上游会话逻辑](https://github.com/basketikun/chatgpt2api/blob/92dd80e91543157d36a4ddad60e765c5293760e9/services/protocol/conversation.py#L217)：尺寸文字提示位于 `build_image_prompt`；Codex 分支传递 `request.size`，普通分支进入会话生图。
- [上游 Codex 工具构造](https://github.com/basketikun/chatgpt2api/blob/92dd80e91543157d36a4ddad60e765c5293760e9/services/openai_backend_api.py#L775)：工具使用 `str(size or "1024x1024")`。因此未派生尺寸时，该路径默认请求 `1024x1024`，不等于自由选择任意尺寸；显式字符串 `auto` 则原样传递。
- [本地 2.6/GIF 补丁](../lib/backend-gif-patch.js)：增加三种 2.6 别名与 GIF 提示选项，没有将它们变成 Codex 路由。

管理端和 Provider 校验的是模型标识格式。`/local/models` 对 `/v1/models` 返回值做格式过滤和去重，没有证明每个模型支持图像生成，也没有证明支持 1K、2K、4K。模拟测试中语法正确的 `gpt-5` 能进入请求构造，只说明本地没有能力过滤。

## Responses 入口

此项目的 `/v1/responses` 是兼容实现。Python 默认值逻辑把尺寸写到 `type: "image_generation"` 的工具对象；它不改顶层模型。上游读取第一个此类工具的 `size` 与 `quality`，连同顶层 `model` 创建 `ConversationRequest`，再沿同样的普通会话/Codex 路由处理。因此仅看到 Responses 工具里存在 `size`，还不足以证明最后使用原生尺寸参数。[上游 Responses 处理](https://github.com/basketikun/chatgpt2api/blob/92dd80e91543157d36a4ddad60e765c5293760e9/services/protocol/openai_v1_response.py#L426)

## 审查时发现的边界

- Python 的档位处理会转小写，但不像 JS 那样去首尾空白；通过管理页面正常保存的值已经过 JS 归一化，外部手写请求则存在差异。
- Responses 默认值逻辑支持 `aspect_ratio`，没有读取 `aspectRatio`；支持工具级及顶层 `resolution`，没有读取 `imageTier`。工具自身已有 `size` 时保留该值。
- 管理桥接与 Host Service 现在都对 GIF 缺失尺寸显式使用 `auto`，两条入口行为一致。Python 的 JSON 默认值函数仍没有同样的 GIF 分支；绕过这两个 JS 入口、直接用外部请求发送 GIF 且遗漏 `size` 时，仍可能继承静态图档位。调用方显式传 `size: "auto"` 可表达不派生静态尺寸的意图。
- 托管启动器安装入口并设置偏好文件环境变量；若采用已经运行的兼容服务，会提前返回。该服务是否具备相同包装层需另行检查运行配置；此处仅记录代码路径，未认定当前服务发生配置偏差。[启动逻辑](../lib/platform-backend.js)

## 显示建议与验证范围

建议把选择器称为“分辨率偏好”，保存按钮称为“保存模型与分辨率偏好”。选择非自动档位且没有识别到比例时，显示“当前未指定比例，所选档位尚未换算为请求尺寸”。帮助文字说明普通模型接收尺寸提示、Codex 接收 `size`，最终像素以上游实际返回为准。

请求记录若包含 `resolution` 或 `size`，应标注为请求档位或请求尺寸；实际宽高只从图片内容解码后记录。测试使用的 Base64 是模拟数据，断言其原样传递仅验证传输行为，不证明图片格式或像素尺寸。

本地检查命令：

```sh
node --test tests/image-resolution-contract.test.mjs tests/image-preferences.test.mjs tests/provider.test.mjs
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_dsh_backend_entry.py'
```

新增 [请求行为回归测试](../tests/image-resolution-contract.test.mjs) 固定 21 组已有映射、无比例不派生尺寸、显式尺寸优先、保存后重新读取、管理桥接与 Provider 的传输行为。Python 现有测试通过桩 ASGI 应用检查默认值及上传内容保留。测试通过与真实上游接受尺寸、最终像素符合请求是不同证据层级。
