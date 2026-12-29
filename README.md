<div align="center">

# RAM Diet

**Find how little memory your Docker app really needs, by giving it less until it breaks.**

[![CI](https://github.com/alshadnjr/ram-diet/actions/workflows/ci.yml/badge.svg)](https://github.com/alshadnjr/ram-diet/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-0b1a22)](LICENSE)
[![Node 22+](https://img.shields.io/badge/node-22%2B-28414e)](package.json)
[![No dependencies](https://img.shields.io/badge/dependencies-none-28414e)](package.json)

[**Squeeze an app in your browser**](https://alshadnjr.github.io/ram-diet/) · [Use it on your app](#use-it-on-your-app) · [Scoreboard](#scoreboard) · [Can I trust the number?](#can-i-trust-the-number)

<a href="https://alshadnjr.github.io/ram-diet/"><img src="docs/demo.webp" width="900" alt="A press squeezes a tin that says Elasticsearch. With too little memory the tin bursts and the page turns red. A nutrition label beside it ends with: suggested limit 940 MB." /></a>

</div>

How much memory should an app get? It's tempting to guess, and then double it to be safe. Watching the app doesn't settle it either, because many apps use whatever they are given. We gave Elasticsearch 4 GB and saw it use 2.59 GB. It passed the same test with **752 MB**. Watching can also say too little: MongoDB was seen using 180 MB, and was killed at 182 MB.

RAM Diet tries it. It runs your app with less and less memory and runs **your own test** each time, until the app is killed, gives wrong answers or gets too slow. Then it adds a safety margin, and tests that limit too.

## Try it

You need [Docker](https://docs.docker.com/get-docker/) and Node 22 or newer. This measures Redis and takes about a minute:

```sh
npx github:alshadnjr/ram-diet --app redis
```

```text
┌────────────────────────────────────────────────┐
│ MEMORY FACTS                                   │
│ redis:7.4.12-alpine                            │
├━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┤
│ You give it                             512 MB │
│ Most it was seen using                   21 MB │
│ Breaks at                        19 MB, killed │
│ Lowest that passed 3 of 3                20 MB │
├━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┤
│ SUGGESTED LIMIT                          25 MB │
│ with a 25% safety margin     95% less than now │
│ Test time at that limit       2.7 s, was 2.6 s │
└────────────────────────────────────────────────┘
```

## Use it on your app

Write `--`, and then exactly what you would write after `docker run`:

```sh
npx github:alshadnjr/ram-diet --from 1g \
  --test "npm run test:api" -- -p 3000:3000 my-app
```

- `--from` is the memory you give the app today.
- `--test` is any command that fails when the app is broken: an API test, a load test, a script with `curl`.

**Tests that run inside the container** need no `--test`. The container runs to its end, and has to finish without an error:

```sh
npx github:alshadnjr/ram-diet --from 2g -- my-app npm test
```

**Three tips for a good answer**

1. **Test your busiest hour.** A test that opens one page finds the memory for one page.
2. **Say when the app is ready**, if the image has no health check: `--ready "curl -f localhost:3000/health"`. Otherwise the test starts after 3 seconds.
3. **Keep the test outside the app's container.** Whatever you start with `docker exec` shares the app's memory. To reach the app's network from a container next to it, use its id: `docker run --rm --network container:$CONTAINER redis redis-cli ping`.

It creates its own container for every try and removes it afterwards, also when you press Ctrl C. It never touches other containers. If you connect a volume or a database, though, that is really used, so point it at test data.

<details>
<summary><b>All options</b></summary>

| Option                | What it does                                                                     | Default                      |
| --------------------- | -------------------------------------------------------------------------------- | ---------------------------- |
| `--test <command>`    | tests the running app; exit code 0 means it works                                | the container ends by itself |
| `--ready <command>`   | succeeds once the app can be tested                                              | health check, or 3 seconds   |
| `--from <size>`       | the limit you use today, such as `512m` or `2g`                                  | `1g`                         |
| `--margin <percent>`  | added on top of the lowest limit that works                                      | `25`                         |
| `--slow <times>`      | this many times slower than normal counts as broken                              | `2`                          |
| `--repeat <times>`    | passes in a row needed for the answer                                            | `3`                          |
| `--timeout <seconds>` | longest time one normal test may take                                            | `600`                        |
| `--json <file>`       | saves every try                                                                  |                              |
| `--app <name>`        | measures one of the ready-made apps below (their tests need Linux, macOS or WSL) |                              |

Your commands run in your own shell and can use `$CONTAINER`, the container's id. The exit code is 0 when the suggested limit passed its last check.

</details>

## Scoreboard

Twelve popular apps, measured with this tool on a machine with 4 processors. Every single try is in [`results/`](results).

| App               | Seen using | Breaks at        | Lowest that passed | Suggested  |
| ----------------- | ---------- | ---------------- | ------------------ | ---------- |
| **nginx**         | 7 MB       | 6 MB, killed     | 7 MB               | **9 MB**   |
| **Redis**         | 21 MB      | 19 MB, killed    | 20 MB              | **25 MB**  |
| **Memcached**     | 39 MB      | 38 MB, killed    | 39 MB              | **49 MB**  |
| **Prometheus**    | 59 MB      | 47 MB, too slow  | 48 MB              | **60 MB**  |
| **PostgreSQL**    | 176 MB     | 100 MB, killed   | 104 MB             | **130 MB** |
| **MariaDB**       | 133 MB     | 114 MB, killed   | 117 MB             | **147 MB** |
| **RabbitMQ**      | 143 MB     | 135 MB, killed   | 138 MB             | **173 MB** |
| **Gitea**         | 251 MB     | 164 MB, too slow | 168 MB             | **210 MB** |
| **MongoDB**       | 180 MB     | 182 MB, killed   | 189 MB             | **237 MB** |
| **Grafana**       | 688 MB     | 346 MB, killed   | 360 MB             | **450 MB** |
| **n8n**           | 719 MB     | 598 MB, crashed  | 612 MB             | **765 MB** |
| **Elasticsearch** | 2.59 GB    | 724 MB, killed   | 752 MB             | **940 MB** |

<details>
<summary><b>What each test does, and how to repeat it</b></summary>

| App           | The test                                          | Repeat it             |
| ------------- | ------------------------------------------------- | --------------------- |
| nginx         | 40,000 page views, 50 at a time                   | `--app nginx`         |
| Redis         | 200,000 writes and 200,000 reads                  | `--app redis`         |
| Memcached     | 60,000 values stored and read back                | `--app memcached`     |
| Prometheus    | 8,000 queries, 20 at a time                       | `--app prometheus`    |
| PostgreSQL    | a 500,000-row bank, 10,000 payments from 10 users | `--app postgres`      |
| MariaDB       | 40,000 mixed queries from 10 users                | `--app mariadb`       |
| RabbitMQ      | 300,000 messages sent and received                | `--app rabbitmq`      |
| Gitea         | 3,000 page views, 20 at a time                    | `--app gitea`         |
| MongoDB       | 100,000 documents stored, indexed and summed      | `--app mongo`         |
| Grafana       | 3,000 page views, 20 at a time                    | `--app grafana`       |
| n8n           | 3,000 requests, 20 at a time                      | `--app n8n`           |
| Elasticsearch | 20,000 documents stored, 600 searches             | `--app elasticsearch` |

</details>

"Seen using" is the most that `docker stats` showed while the app had plenty. It looks about once a second, so short peaks are missed.

**Don't copy these numbers into production.** They fit these small tests. Your data and your users decide what your app needs, so measure your own.

## How it works

1. **Normal.** The test runs three times with `--from`. The slowest of the three is "normal".
2. **Search.** It tries Docker's minimum, 6 MB, and then keeps halving the gap between the last limit that worked and the last that broke. Halving goes by ratio, so 1 GB and 6 MB meet at 78 MB. It stops when the two are 4% apart.
3. **Proof.** The lowest limit has to pass three times in a row. If it fails once, the limit goes up a step and starts again.
4. **Margin.** 25% is added, and that limit is tested as well.

An app counts as broken when:

| Result                   | What happened                                                                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **killed**               | Linux killed it, or any process inside it, for using too much memory. This counts even if the app restarts that process and the test passes. |
| **crashed**              | it stopped by itself                                                                                                                         |
| **test failed**          | it ran, but gave a wrong answer or none                                                                                                      |
| **too slow**             | it passed, but took more than twice as long as normal (plus half a second)                                                                   |
| **didn't start in time** | it wasn't ready long after it normally is                                                                                                    |

A kill is certain, so it counts at once. The others have to happen twice in a row, because a test can also stumble by accident. Swap is switched off, because an app that spills to disk would seem to need less than it does.

The search is about 90 lines in [`src/search.js`](src/search.js), and the part that runs Docker is in [`src/docker.js`](src/docker.js). There are no dependencies and there is no AI in it.

## Can I trust the number?

As much as you trust your test. What we checked:

**Does it give the same answer twice?** We measured all twelve apps again:

| App                                                 | First  | Again            |
| --------------------------------------------------- | ------ | ---------------- |
| nginx                                               | 7 MB   | 6 MB             |
| Redis, Memcached, PostgreSQL, MariaDB, MongoDB, n8n |        | exactly the same |
| Gitea                                               | 168 MB | 167 MB           |
| Prometheus                                          | 48 MB  | 46 MB            |
| RabbitMQ                                            | 138 MB | 143 MB           |
| Grafana                                             | 360 MB | 375 MB           |
| Elasticsearch                                       | 752 MB | 724 MB           |

So it's within 5%, or 1 MB for the tiny ones. The 25% margin is there to cover that. RabbitMQ once needed 151 MB while the machine was busy with other work, so let the machine rest while you measure.

What it can't know:

- **A light test gives a low number.** Memory that only fills after days, with real users or with real data, doesn't show up in a short test.
- **Machines differ.** Some apps start one worker per processor, so measure on a machine like your server.
- **A smaller limit alone doesn't lower the bill.** You save when more apps fit on one server, or when you can rent a smaller one.
- It tests one container at a time, and only memory. Kubernetes and several apps together are not supported yet.

## How it differs from other tools

| Tool                                                              | Looks at                      | Tells you                                        |
| ----------------------------------------------------------------- | ----------------------------- | ------------------------------------------------ |
| `docker stats` and dashboards                                     | what the app uses now         | nothing about what happens with less             |
| [Kruize](https://github.com/kruize/autotune) and similar advisers | past use in Kubernetes        | a suggestion from history                        |
| [LeanDock](https://pypi.org/project/leandock/)                    | Docker Compose apps           | smaller limits, undone if the app keeps crashing |
| **RAM Diet**                                                      | your own test, at every limit | the point where it breaks, and how               |

This table is based on their documentation. We haven't run them side by side.

## Test scoreboard

Everything here runs again on every change, and the website is only published when all of it passes.

| What                | How                                                                                             | Checks                       |
| ------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------- |
| **The search**      | six groups of pretend apps, with needs from 7 MB to 8 GB, shaky ones included                   | 6                            |
| **The command**     | wrong input, missing Docker, output, and the published numbers                                  | 15                           |
| **Real containers** | apps that are killed, give wrong answers, hang, or lose a helper process; clean-up after Ctrl C | 12                           |
| **The website**     | every button, keyboard only, light and dark, nine screen widths, no 3D, accessibility           | 15, on 5 browsers and phones |

## Working on the code

```sh
git clone https://github.com/alshadnjr/ram-diet
cd ram-diet && npm install
npm run check         # types and style
npm test              # quick checks, no Docker needed
npm run test:docker   # with real containers, about 2 minutes
npm run dev           # the website, with live reload
npm run site:build && npm run test:browser
```

To add an app to the scoreboard, write `apps/<name>.json` like the others, measure it with `--app <name> --json results/<name>.json`, and add its row above. The tests check that the numbers agree.

The website uses [three.js](https://threejs.org), [GSAP](https://gsap.com), [Lenis](https://lenis.darkroom.engineering) and the [Libre Franklin](https://github.com/impallari/Libre-Franklin) typeface. It has no trackers and loads nothing from other sites.

## Licence

[MIT](LICENSE)
