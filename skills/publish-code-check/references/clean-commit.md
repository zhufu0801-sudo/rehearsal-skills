# 从一次干净的提交开始

## 名单（放在仓库外面，或者写进 .gitignore）

只写真的有的文件。`git add` 里只要有一个名字不存在，就一个都加不进去。

```
README.md
LICENSE
package.json
src/
public/
docs/*.md
!docs/内部.md
```

## 做法一：新文件夹（最省事）

把名单里的东西复制到空文件夹，`git init`，提交一次。身份直接写在命令里：不写就会用这台电脑平常的名字和邮箱，或者提交失败。

```
git init -b main
git add README.md LICENSE package.json src public docs   # 一个个写，不用 git add -A
python3 -I <这个 skill 的文件夹>/scripts/scan.py . --words ../词表.txt --allow ../名单.txt
git -c user.name=<GitHub 账号名> -c user.email=<noreply 邮箱> commit -m "First public release"
python3 -I <这个 skill 的文件夹>/scripts/scan.py . --words ../词表.txt --allow ../名单.txt   # 再查一次：提交说明、作者
```

`--allow` 会拿下次要提交的文件和名单核对，多出来的都会报。

## 做法二：在原来的仓库里开一条没有历史的分支

```
git worktree add --detach ../公开用           # 不动正在用的文件夹
cd ../公开用
git checkout --orphan public
git read-tree --empty                        # 这一步不能省
git add README.md LICENSE package.json src public docs
```

后面和做法一一样：查、写明身份提交、再查。

`checkout --orphan` 之后，原来的文件全都还排在要提交的队里。不先清空，只 `git add` 名单里的也没用，内部文件会跟着一起提交。扫描时会连旧历史一起查，那是原仓库的；推上去的只有 `public` 这一条，推的时候写清楚：

```
git push <新仓库> public:main
```

不要在正在用的文件夹里 `git reset --hard`，会丢掉还没提交的改动。也不要把原来的仓库直接改成公开：旧的提交、分支、Issue 会一起公开。

## 推之前最后看一眼

```
git log --format='%an <%ae> | %cn <%ce> | %B'   # 只有该有的提交，作者和提交人都是 noreply，说明里没有对话网址
git ls-files                                    # 和名单一样
```
