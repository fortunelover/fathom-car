# Fathom Car 全球车型基础库

`vehicles.json` 是独立的衍生数据库，依据 [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。可以直接从本目录取得完整的衍生数据。上游许可与署名说明随附于 [LICENSE-DATA](./LICENSE-DATA)。

- 数据由 [gor3a / vehicle-makes-models](https://github.com/gor3a/vehicle-makes-models) 整理，车辆资料主要来自 [autoevolution.com](https://www.autoevolution.com/)，部分埃及市场记录由上游项目补充。
- 固定使用 [2026-12-27 发布的 v1.0.4](https://github.com/gor3a/vehicle-makes-models/releases/tag/v1.0.4)。[原始压缩包](https://github.com/gor3a/vehicle-makes-models/releases/download/v1.0.4/vehicle-data-json.zip) 的 SHA-256 为 `635e44539797b3a8219d4cb2b425adcd72ebb129e57e27dfef3a53ac603ebaab`。
- Fathom Car 从上游 JSON 选取常用规格，略去原始详情大字段，将记录整理成行数组，清理明显异常的数值。文件中的 `fields` 和 `engineFields` 分别说明车型、动力记录的列顺序。年份、数值或文本为 `null` 时表示缺少可靠记录。
- 数据共含 216 个品牌、3,640 个车系、8,102 条代际记录及 31,520 条动力记录。另有 283 个车系仅收录名称，没有代际，因此共有 8,385 条可搜索记录。代际名称可能代表车身样式、中期改款或独立动力分组。重复名称、缺失版本或规格误差可能存在。
- 使用时请区分地区配置、生产年份和车辆首次上牌年份。库中实际有售版本可能不全，选装和车辆身份仍需查证。用户数据、市场挂牌与另行撰写的专题档案均独立存放。

## 重建

在项目根目录执行以下命令。Node.js 24 在 Windows 上使用系统自带的 tar.exe，在其他平台上使用 unzip。日常搜索不联网。重新导入会校验上游压缩包摘要，验证成功后生成 `catalog/vehicles.json`。

```sh
node tools/import-models.js
```

已有上游压缩包时可以离线重建。

```sh
node tools/import-models.js /path/to/vehicle-data-json.zip
```

## 国内车型馆

`china.bin` 是独立的本地索引，汇总国内目录、车系名称和按年款归类的参数表。Fathom Car 对字段进行了清理、去重、改名和分块压缩。配置数据来自 [PyLab.me / swoiow](https://github.com/swoiow/autohome)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，[许可说明](LICENSE-PyLab)）及 [utf6](https://github.com/utf6/Cars_Data)（[MIT](LICENSE-utf6)）。[国内车型数据](../docs/国内车型数据.md) 记录了其他车系、款名来源、快照版本、再分发限制和已知缺口。
