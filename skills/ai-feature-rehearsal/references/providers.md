# 各家接口的规矩

2026-12 查的官方文档。变得很快，用的时候再打开原文核对一次。

- **Claude 的 OpenAI 兼容接口**：`response_format` 只收 `json_schema` 加 `strict: true`，`json_object` 回 400；新模型不收小于 1 的 `temperature`。https://platform.claude.com/docs/en/api/openai-sdk
- **DeepSeek**：文档只写了 `json_object`，提示里要有 json 这个词和例子；有时只回空格。402 是余额不足，422 是参数不对。https://api-docs.deepseek.com/guides/json_mode/
- **OpenAI 的新模型**：不收 `temperature`，字数上限用 `max_completion_tokens`，不用 `max_tokens`。

想几家都能用：先送 `json_object`，回 400 或 422 再送 `json_schema`，再不行就不带格式；并且自己从回答里取出 `{…}`，不假设整段都是 JSON。换型号以后，把三种 `rule-` 各跑一遍。
