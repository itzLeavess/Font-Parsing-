---
name: code-optimization
description: >
  Use this skill when the user asks to optimize, clean up, refactor, audit,
  reduce bundle size, reduce memory usage, improve performance, remove unused files,
  remove unused dependencies, or improve maintainability of a completed code project.
  Especially use it for Vibe Coding / AI-generated projects.
  Do not use it for adding new features or changing product design.
---

# Code Optimization Skill｜代码优化与工程体检技能

## Purpose｜技能目的

This skill helps review and optimize a completed code project after the main product functions have been built.

本 Skill 用于在项目主要功能完成后，对代码质量、性能、体积、内存占用和可维护性进行体检与优化。

The main goal is not aggressive refactoring, but making the project more stable, lightweight, maintainable, and suitable for portfolio presentation or deployment.

核心目标不是炫技式重构，而是让项目更稳定、更轻量、更好维护，更适合上线、演示或放入作品集。

---

## When to Use｜什么时候使用

Use this skill when the user asks for:

- code optimization
- project cleanup
- performance review
- bundle size reduction
- memory usage reduction
- dependency cleanup
- unused file cleanup
- refactoring suggestions
- Vibe Coding project review
- frontend project audit
- pre-deployment project check

当用户提出以下需求时使用：

- 代码优化
- 项目体检
- 清理无用文件
- 清理无用依赖
- 减少文件体积
- 减少内存占用
- 优化前端性能
- 优化首屏加载
- 检查 Vibe Coding 项目质量
- 项目上线前检查
- 作品集项目整理

---

## When Not to Use｜什么时候不要使用

Do not use this skill when the user is asking to:

- add a new product feature
- redesign the UI
- rewrite the entire project from scratch
- change the product direction
- migrate frameworks unless explicitly requested
- make speculative optimizations without evidence

当用户只是要求新增功能、重新设计界面、推翻重写项目、迁移技术栈时，不要默认使用本 Skill，除非用户明确要求“优化代码”。

---

## Core Principles｜核心原则

1. Analyze before modifying.
2. Do not change existing product behavior.
3. Do not change visual design unless explicitly requested.
4. Avoid large-scale refactoring.
5. Modify one optimization point at a time.
6. Explain every change clearly.
7. Prefer stability and maintainability over cleverness.

中文原则：

1. 先分析，再修改。
2. 不改变现有功能。
3. 不改变现有视觉，除非用户明确要求。
4. 不要一上来大规模重构。
5. 每次只处理一个明确优化点。
6. 每次修改后说明改了什么、为什么改、如何测试。
7. 优先保证稳定性和可维护性，不追求炫技。

---

## Required Workflow｜必须遵守的流程

### Step 1：Project Audit First

Before changing code, inspect the project and output an audit report.

The audit should cover:

- project structure
- unused files
- unused dependencies
- duplicate code
- oversized components
- bundle size risks
- image/font/static asset size
- memory leak risks
- unnecessary re-renders
- error handling
- maintainability issues

修改代码前，必须先输出项目体检报告。

---

### Step 2：Classify Issues by Priority

Classify all issues into:

- P0：Must fix immediately
- P1：Should fix before deployment or portfolio presentation
- P2：Can improve gradually
- P3：Not worth fixing now

---

### Step 3：Ask Before Risky Changes

If an optimization may affect product behavior, UI, data structure, routing, or deployment, explain the risk before modifying.

如果优化可能影响功能、视觉、数据结构、路由或部署，必须先说明风险。

---

### Step 4：Make Small Changes

When modifying code:

- change one optimization point at a time
- avoid broad rewrites
- avoid introducing new dependencies
- preserve existing behavior
- preserve existing visual style
- explain all changed files

---

## Audit Report Format｜体检报告格式

When auditing the project, use this format:

```markdown
# Project Code Optimization Audit Report

## 1. Overall Conclusion

Current project status:

- Function completeness:
- Maintainability:
- Performance risk:
- Bundle size risk:
- Memory risk:
- Deployment readiness:

Summary:

---

## 2. Issues by Priority

| Priority | Issue | Impact | Recommendation |
|---|---|---|---|
| P0 |  |  |  |
| P1 |  |  |  |
| P2 |  |  |  |
| P3 |  |  |  |

---

## 3. Recommended Optimization Order

1. 
2. 
3. 
4. 
5. 

---

## 4. Risks

Potential risks before modification:

- 
- 
- 

---

## 5. Next Step

Recommend starting from the highest-impact P0 or P1 issue.