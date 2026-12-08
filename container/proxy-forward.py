#!/usr/bin/env python3
"""Forward Docker bridge traffic to the host's SSH-tunneled proxy.

Compatible with the system Python 3.5 shipped by Ubuntu 16.04-era hosts.
The listener binds only to the gateway address of the weiqi-dev Compose
network, rather than exposing the proxy on every host interface.
"""
import asyncio
import subprocess

PROJECT = "weiqi-dev"
LISTEN_PORT = 1081
TARGET_HOST = "127.0.0.1"
TARGET_PORT = 1080


def docker_gateway():
    network_ids = subprocess.check_output([
        "docker", "network", "ls", "-q",
        "--filter", "label=com.docker.compose.project=" + PROJECT
    ]).decode("utf-8").split()

    if network_ids:
        network = network_ids[0]
    else:
        network = "bridge"

    value = subprocess.check_output([
        "docker", "network", "inspect", network,
        "--format", "{{(index .IPAM.Config 0).Gateway}}"
    ]).decode("utf-8").strip()

    if not value or value == "<no value>":
        raise RuntimeError("Unable to discover Docker gateway for " + network)
    return value


async def pipe(reader, writer):
    try:
        while True:
            data = await reader.read(65536)
            if not data:
                break
            writer.write(data)
            await writer.drain()
    except (ConnectionError, asyncio.CancelledError):
        pass
    finally:
        writer.close()


async def handle(client_reader, client_writer):
    try:
        remote_reader, remote_writer = await asyncio.open_connection(
            TARGET_HOST, TARGET_PORT
        )
        await asyncio.gather(
            pipe(client_reader, remote_writer),
            pipe(remote_reader, client_writer)
        )
    except Exception as error:
        print("连接失败: {}".format(error), flush=True)
        client_writer.close()


def main():
    listen_host = docker_gateway()
    loop = asyncio.get_event_loop()
    server = loop.run_until_complete(
        asyncio.start_server(handle, listen_host, LISTEN_PORT)
    )
    print("转发服务: {}:{} -> {}:{}".format(
        listen_host, LISTEN_PORT, TARGET_HOST, TARGET_PORT
    ), flush=True)
    try:
        loop.run_forever()
    finally:
        server.close()
        loop.run_until_complete(server.wait_closed())
        loop.close()


if __name__ == "__main__":
    main()
