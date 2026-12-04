---
title: Optional Configuration
---

You can set these environment variables to configure the container. They are not required, but can be useful in some cases.

| Env                     | Default   | Example     | Description                                                          |
| ----------------------- | --------- | ----------- | -------------------------------------------------------------------- |
| `PORT`                  | `51821`   | `6789`      | TCP port for Web UI.                                                 |
| `HOST`                  | `0.0.0.0` | `localhost` | IP address web UI binds to.                                          |
| `INSECURE`              | `false`   | `true`      | If access over http is allowed                                       |
| `DISABLE_IPV6`          | `false`   | `true`      | If IPv6 support should be disabled                                   |
| `DISABLE_VERSION_CHECK` | `false`   | `true`      | Never query GitHub for a newer release (air-gapped or blocked hosts) |

/// note | IPv6 Caveats

Disabling IPv6 will disable the creation of the default IPv6 firewall rules and won't add a IPv6 address to the interface and clients.

You will however still see a IPv6 address in the Web UI, but it won't be used.

This option can be removed in the future, as more devices support IPv6.

///

## Docker and Podman secrets

Credentials can be read from mounted files instead of environment variables. For each credential that supports it, set either the variable or its `_FILE` variant (never both). `INIT_PASSWORD_FILE` is supported; the `_FILE` value is the path **inside the container**:

```yaml
services:
    awg-easy:
        environment:
            INIT_ENABLED: 'true'
            INIT_USERNAME: admin
            INIT_PASSWORD_FILE: /run/secrets/admin_password
        secrets:
            - admin_password

secrets:
    admin_password:
        file: ./secrets/admin_password
```

The file must contain valid UTF-8. One final line ending (LF or CRLF) is removed, all other characters are preserved. Startup fails if both variables are set, the file is unreadable or invalid UTF-8, or the resulting value is empty.
