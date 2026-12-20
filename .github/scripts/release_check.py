"""校验发布 Tag 与双端包版本（python/pyproject.toml & ts/package.json）一致，并提取 CHANGELOG 说明。"""

from __future__ import annotations

import ast
import json
import pathlib
import re
import sys
import tomllib

_TAG_RE = re.compile(r"^v(\d+\.\d+\.\d+)(?:-(alpha|beta|rc)\.(\d+))?$")
_PRE_MAP = {"alpha": "a", "beta": "b", "rc": "rc"}


def _semver_to_pep440(tag: str) -> str | None:
    """将标准 SemVer Tag（含 `-alpha.N`/`-beta.N`/`-rc.N`）映射为 Python PEP 440 版本号。"""
    match = _TAG_RE.fullmatch(tag)
    if not match:
        return None
    base, pre_kind, pre_num = match.groups()
    if pre_kind is None:
        return base
    return f"{base}{_PRE_MAP[pre_kind]}{pre_num}"


def main() -> int:
    if len(sys.argv) != 3:
        print("Usage: python .github/scripts/release_check.py <tag> <output_notes_path>", file=sys.stderr)
        return 1

    tag = sys.argv[1].strip()
    output_path = pathlib.Path(sys.argv[2])
    expected_pep440 = _semver_to_pep440(tag)
    if expected_pep440 is None:
        print(
            f"Invalid release tag format (expected vX.Y.Z or vX.Y.Z-(alpha|beta|rc).N): {tag!r}",
            file=sys.stderr,
        )
        return 1
    expected_semver = tag[1:]

    py_data = tomllib.loads(pathlib.Path("python/pyproject.toml").read_text(encoding="utf-8"))
    py_ver = str(py_data["project"]["version"]).strip()
    if py_ver != expected_pep440:
        print(
            f"Python version mismatch: tag={tag!r} expects {expected_pep440!r}, pyproject.toml={py_ver!r}",
            file=sys.stderr,
        )
        return 1

    init_path = pathlib.Path("python/src/tidaltolabs/agent_protocol/__init__.py")
    init_tree = ast.parse(init_path.read_text(encoding="utf-8"), filename=str(init_path))
    init_ver: str | None = None
    for node in init_tree.body:
        if (
            isinstance(node, ast.Assign)
            and any(isinstance(t, ast.Name) and t.id == "__version__" for t in node.targets)
            and isinstance(node.value, ast.Constant)
            and isinstance(node.value.value, str)
        ):
            init_ver = node.value.value.strip()
    if init_ver != expected_pep440:
        print(
            f"Python __version__ mismatch: tag={tag!r} expects {expected_pep440!r}, "
            f"{init_path} has {init_ver!r}",
            file=sys.stderr,
        )
        return 1

    ts_data = json.loads(pathlib.Path("ts/package.json").read_text(encoding="utf-8"))
    ts_ver = str(ts_data["version"]).strip()
    if ts_ver != expected_semver:
        print(f"TypeScript version mismatch: tag={tag!r}, package.json={ts_ver!r}", file=sys.stderr)
        return 1

    changelog_path = pathlib.Path("CHANGELOG.md")
    if not changelog_path.exists():
        print("Missing CHANGELOG.md", file=sys.stderr)
        return 1

    changelog = changelog_path.read_text(encoding="utf-8")
    pattern = re.compile(
        rf"^##\s+(?:\[(?:{re.escape(expected_semver)}|{re.escape(expected_pep440)})\](?=\s|$|[(:])|(?:{re.escape(expected_semver)}|{re.escape(expected_pep440)})(?=\s|$))[^\n]*\n(.*?)(?=^##\s+|\Z)",
        re.MULTILINE | re.DOTALL,
    )
    match = pattern.search(changelog)
    if not match or not match.group(1).strip():
        print(f"CHANGELOG.md does not contain a non-empty section for {expected_semver}", file=sys.stderr)
        return 1

    mirror_hint = (
        "\n<details>\n"
        "<summary>国内 PyPI 镜像同步滞后兜底命令</summary>\n\n"
        "发版后 5–30 分钟内若国内镜像（清华/阿里/腾讯源）尚未同步全部锁步包，可临时补充官方源：\n\n"
        "```bash\n"
        f"# uv 项目\n"
        f"uv lock --refresh --extra-index-url https://pypi.org/simple --index-strategy unsafe-best-match\n"
        f"# pip 项目\n"
        f'pip install --upgrade --extra-index-url https://pypi.org/simple "tidaltolabs-agent-protocol=={expected_pep440}"\n'
        "```\n"
        "</details>\n"
    )
    notes = f"# Release v{expected_semver}\n\n{match.group(1).strip()}\n{mirror_hint}"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(notes, encoding="utf-8")
    print(f"Verified dual-runtime release v{expected_semver} (py={expected_pep440}) -> {output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
