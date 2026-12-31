#!/usr/bin/env node
'use strict';
/**
 * 查询 TD 缺陷详情并下载图片和附件到本地
 * 用法：node get.js <TD key> [--output-dir <dir>]
 *       node get.js --id <内部ID> [--output-dir <dir>]
 * 示例：node get.js 2025112000393
 *       node get.js 2025112000393 --output-dir <projectRoot>/.cospowers/docs/fixbug/2025112000393/internal
 *       node get.js --id 12345 --output-dir <projectRoot>/.cospowers/docs/fixbug/12345/internal
 *
 * 注意：图片/附件属过程材料，--output-dir 应指向 TD 目录下的 internal/（与 _image_index/ 同层），
 *       不要指向 TD 根目录或 output/。
 */

const path = require('path');
const fs   = require('fs');
const api  = require('./td_api');

function parseArgs(args) {
  let key = null;
  let id  = null;
  let outputDir = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--id' && args[i + 1]) {
      id = args[++i];
    } else if (args[i] === '--output-dir' && args[i + 1]) {
      outputDir = args[++i];
    } else if (!key && !args[i].startsWith('--')) {
      key = args[i].replace(/^TD/i, '');
    }
  }

  return { key, id, outputDir };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('用法: node get.js <TD key> [--output-dir <dir>]');
    console.error('      node get.js --id <内部ID> [--output-dir <dir>]');
    process.exit(1);
  }

  const { key, id, outputDir } = parseArgs(args);

  let raw;
  if (id) {
    raw = await api.getById(id);
  } else if (key) {
    raw = await api.getByKey(key);
  } else {
    console.error('错误: 请提供 TD 号或内部 ID');
    process.exit(1);
  }

  const defect = api.formatDefect(raw);

  // 如果指定了输出目录，下载图片和附件
  if (outputDir) {
    // 下载 desc 中的图片
    if (defect.desc) {
      const imgResult = await api.downloadImagesToLocal(defect.desc, outputDir);
      defect.desc = imgResult.desc;
      defect.image_count = imgResult.imageCount;
      if (imgResult.failedImages && imgResult.failedImages.length > 0) {
        defect.failed_images = imgResult.failedImages;
      }
    } else {
      defect.image_count = 0;
    }

    // 下载附件
    if (defect.attachments && defect.attachments.length > 0) {
      const attResult = await api.downloadAttachmentsToLocal(defect.attachments, outputDir);
      defect.attachment_count = attResult.downloaded;
      if (attResult.failed && attResult.failed.length > 0) {
        defect.failed_attachments = attResult.failed;
      }
    } else {
      defect.attachment_count = 0;
    }

    // 下载评论图片(从 comment 字段解析)
    const rawComment = raw?.fields?.comment || raw?.comment || '';
    if (rawComment) {
      const cmtResult = await api.downloadCommentImagesToLocal(rawComment, outputDir);
      defect.comments = cmtResult.comments;
      defect.comment_image_count = cmtResult.imageCount;
      if (cmtResult.failedImages && cmtResult.failedImages.length > 0) {
        defect.failed_comment_images = cmtResult.failedImages;
      }
    } else {
      defect.comments = [];
      defect.comment_image_count = 0;
    }
  }

  console.log(JSON.stringify(defect, null, 2));
}

main().catch(e => { console.error(e.message); process.exit(1); });
