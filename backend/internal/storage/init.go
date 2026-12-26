package storage

import (
	"context"
	"errors"
	"fmt"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/itzraghavv/pixel-pals/backend/internal/platform"
)

// Init creates the bucket if needed and lets the web origins upload and read images.
// It does not grant public reads, which providers configure differently.
func Init(ctx context.Context, c platform.Config) error {
	if c.S3Bucket == "" || len(c.Origins) == 0 {
		return errors.New("S3_BUCKET and CORS_ORIGINS are required")
	}
	client, err := newClient(c)
	if err != nil {
		return err
	}
	_, err = client.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: aws.String(c.S3Bucket)})
	var owned *types.BucketAlreadyOwnedByYou
	var exists *types.BucketAlreadyExists
	if err != nil && !errors.As(err, &owned) && !errors.As(err, &exists) {
		return fmt.Errorf("create bucket: %w", err)
	}
	_, err = client.PutBucketCors(ctx, &s3.PutBucketCorsInput{
		Bucket: aws.String(c.S3Bucket),
		CORSConfiguration: &types.CORSConfiguration{CORSRules: []types.CORSRule{{
			AllowedOrigins: c.Origins, AllowedMethods: []string{"GET", "PUT"}, AllowedHeaders: []string{"content-type"},
			MaxAgeSeconds: aws.Int32(3600),
		}}},
	})
	if err != nil {
		return fmt.Errorf("set bucket CORS: %w", err)
	}
	return nil
}
